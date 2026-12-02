import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'

const appUrl = process.env.SCORE_APP_URL ?? 'http://127.0.0.1:5173'
const debugUrl = process.env.SCORE_BROWSER_URL ?? 'http://127.0.0.1:9229'
const tab = await fetch(`${debugUrl}/json/new?about:blank`, { method: 'PUT' }).then(response => response.json())
const socket = new WebSocket(tab.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

let nextId = 0
const pending = new Map()
socket.addEventListener('message', event => {
  const { id, result, error } = JSON.parse(event.data)
  const request = pending.get(id)
  if (!request) return
  pending.delete(id)
  if (error) request.reject(new Error(error.message))
  else request.resolve(result)
})

const analysisResponses = []
socket.addEventListener('message', event => {
  const { method, params } = JSON.parse(event.data)
  if (method === 'Network.responseReceived' && new URL(params.response.url).pathname === '/api/scores/analyze') {
    analysisResponses.push(params.response.status)
  }
  if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
    console.error(...params.args.map(arg => arg.value ?? arg.description))
  }
})

function send(method, params = {}) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true })
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
  }
  return response.result.value
}

async function expect(description, expression, timeout = 10000) {
  const deadline = Date.now() + timeout
  do {
    if (await evaluate(expression)) {
      console.log(`PASS ${description}`)
      return
    }
    await delay(30)
  } while (Date.now() < deadline)
  assert.fail(`${description}\n${await evaluate('document.body.innerText')}`)
}

const fixture = name => readFile(new URL(`fixtures/${name}.musicxml`, import.meta.url), 'utf8')

async function compressedScore(xml, rootPath = 'scores/score.musicxml') {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  await zip.add('META-INF/container.xml', new TextReader(
    `<container><rootfiles><rootfile full-path="${rootPath}"/></rootfiles></container>`,
  ))
  await zip.add('scores/score.musicxml', new TextReader(xml))
  return `Uint8Array.from(atob('${Buffer.from(await zip.close()).toString('base64')}'), byte => byte.charCodeAt(0))`
}
const svg = "document.querySelector('.score-surface svg')"
const measure = "Number(document.querySelector('.position strong')?.textContent)"
const button = label => `[...document.querySelectorAll('.transport button')].find(node => node.textContent === ${JSON.stringify(label)})`
const click = label => evaluate(`${button(label)}.click()`)
const status = text => `document.querySelector('.analysis-status')?.textContent.includes(${JSON.stringify(text)})`
const ready = count => `${status(`분석 완료 · ${count}마디`)} && Boolean(${svg}) && !${button('시작')}?.disabled`
const width = value => send('Emulation.setDeviceMetricsOverride', { width: value, height: 750, deviceScaleFactor: 1, mobile: false })

function upload(name, data) {
  return evaluate(`(() => {
    const input = document.querySelector('input[type=file]')
    const transfer = new DataTransfer()
    transfer.items.add(new File([${data}], ${JSON.stringify(name)}, { type: 'application/xml' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
}

function setNumber(selector, value) {
  return evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)})
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
}

async function run() {
  console.log(`검증 대상: ${appUrl}`)
  await send('Page.bringToFront')
  await width(1280)
  await send('Network.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: appUrl })
  await expect('파일 입력 준비', "Boolean(document.querySelector('input[type=file]'))")

  await send('Network.setBlockedURLs', { urls: ['*/api/*'] })
  await evaluate("document.querySelector('.sample-button').click()")
  await expect('서버 없이 샘플 재생 준비', ready(32))
  await click('시작')
  await setNumber('.player > .field input', '1200')
  await expect('샘플 BPM 변경과 자동 스크롤', `${measure} > 1 && document.querySelector('.score-body').scrollTop > 5`)
  await setNumber('.range-fields label:first-child input', '2')
  await setNumber('.range-fields label:last-child input', '3')
  await evaluate("document.querySelector('.repeat-toggle input').click()")
  await expect('샘플 반복 끝 마디', `${measure} === 3`)
  await expect('샘플 반복 시작 마디로 복귀', `${measure} === 2`)
  assert.equal(await evaluate("performance.getEntriesByType('resource').filter(r => new URL(r.name).pathname.startsWith('/api/')).length"), 0)
  await click('초기화')
  await setNumber('.player > .field input', '120')
  if (process.argv.includes('--sample-only')) return
  await send('Network.setBlockedURLs', { urls: [] })

  // 9마디에서 돌아오는 동작과 반복 해제 후 10마디 진행을 확인하기 위함.
  const fourFour = await fixture('four-four')
  const drum = (duration, type) => `<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>${duration}</duration><type>${type}</type></note>`
  const tenMeasures = fourFour.replace('</part>', `
    <measure number="9">${drum(4, 'half').repeat(2)}</measure>
    <measure number="10">${drum(2, 'quarter').repeat(4)}</measure>
  </part>`)
  await upload('repeat.musicxml', JSON.stringify(tenMeasures))
  await expect('1. 4/4 악보 표시 및 10마디 분석', ready(10))
  await upload('repeat.MXL', await compressedScore(tenMeasures))
  await expect('1. 같은 악보의 MXL도 10마디 표시 및 재생 준비', ready(10))
  await click('시작')
  await expect('2. 120 BPM에서 첫 마디 표시', `${measure} === 1`)
  await delay(1200)
  assert.equal(await evaluate(measure), 1)
  await expect('2. 약 2초에 두 번째 마디로 전환', `${measure} === 2`, 1200)
  await click('일시정지')
  const pausedMeasure = await evaluate(measure)
  await delay(2100)
  assert.equal(await evaluate(measure), pausedMeasure)
  await click('재개')
  await expect('3. 일시정지 위치에서 재개', `${measure} === 3`, 2400)
  await setNumber('.player > .field input', '600')
  assert.equal(await evaluate(measure), 3)
  await expect('4. BPM 변경 후 다음 마디로 진행', `${measure} === 4`, 850)
  await setNumber('.range-fields label:first-child input', '5')
  await setNumber('.range-fields label:last-child input', '9')
  await evaluate("document.querySelector('.repeat-toggle input').click()")
  await expect('5. 5~9마디 반복 시작', `${measure} === 5`)
  await expect('5. 반복 끝 마디 포함', `${measure} === 9`)
  await expect('5. 반복 끝에서 5마디로 복귀', `${measure} === 5`, 1000)
  await expect('6. 반복 해제 직전 9마디', `${measure} === 9`)
  await evaluate("document.querySelector('.repeat-toggle input').click()")
  await expect('6. 반복 해제 후 10마디 진행', `${measure} === 10`, 1000)
  await expect('6. 마지막 마디에서 재생 완료', `Boolean(${button('다시 시작')})`)

  // 화면을 좁혔을 때 같은 마디의 새 강조 위치와 스크롤을 확인하는 테스트.
  const highlight = "document.querySelector('.measure-highlight')"
  const oldBounds = await evaluate(`${highlight}.getAttribute('style')`)
  await evaluate(`window.previousScoreSvg = ${svg}`)
  await width(360)
  await expect('7. 새 SVG와 강조 좌표로 갱신', `${svg} !== window.previousScoreSvg &&
    ${highlight}?.getAttribute('style') !== ${JSON.stringify(oldBounds)} && ${measure} === 10 &&
    document.querySelector('.score-body').scrollTop > 0`)
  const visible = await evaluate(`(() => {
    const highlight = document.querySelector('.measure-highlight').getBoundingClientRect()
    const score = document.querySelector('.score-body').getBoundingClientRect()
    return highlight.top < score.bottom && highlight.bottom > score.top
  })()`)
  assert.equal(visible, true)

  await width(1280)
  await upload('drum-rhythm.mxl', await compressedScore(await fixture('drum-rhythm')))
  await expect('동시 타격·성부 이동·잇단음표·연속 쉼표 마디 분석', ready(8))
  const firstHighlight = await evaluate(`${highlight}.getAttribute('style')`)
  await setNumber('.range-fields label:first-child input', '2')
  await setNumber('.range-fields label:last-child input', '3')
  await evaluate("document.querySelector('.repeat-toggle input').click()")
  await click('시작')
  await expect('복합 리듬 반복 시작과 강조 이동', `${measure} === 2 &&
    ${highlight}.getAttribute('style') !== ${JSON.stringify(firstHighlight)}`)
  await expect('잇단음표 마디 진행', `${measure} === 3`)
  await expect('잇단음표 마디 끝에서 반복 시작점으로 복귀', `${measure} === 2`)

  // OSMD가 그릴 수 있는 꾸밈음으로 분석 실패 후 보기 전용을 확인한다.
  const grace = '<note><grace/><unpitched><display-step>E</display-step><display-octave>5</display-octave></unpitched><type>eighth</type></note>'
  await upload('grace.musicxml', JSON.stringify(fourFour.replace('<note>', `${grace}<note>`)))
  await expect('8. 분석 실패 시 악보 보기 전용', `${status('보기 전용 · 서버에서 분석할 수 없는 악보 구조')} &&
    Boolean(${svg}) && ${button('시작')}.disabled && document.querySelector('.repeat-fields').disabled`)

  // 파일 오류마다 원인을 구별하고 재생을 막는 테스트.
  for (const [name, data, message] of [
    ['bad.mxl', JSON.stringify(fourFour), '.mxl 파일에서 악보를 읽을 수 없습니다'],
    ['missing.mxl', await compressedScore(fourFour, 'missing.musicxml'), '.mxl 파일에서 악보를 읽을 수 없습니다'],
    ['large.mxl', await compressedScore('x'.repeat(10 * 1024 * 1024 + 1)), '압축 해제한 XML 크기가 10 MiB를 초과'],
    ['empty.musicxml', '""', '파일이 비어 있습니다'],
    ['large.musicxml', '"x".repeat(10 * 1024 * 1024 + 1)', '10 MiB를 초과'],
    ['broken.musicxml', '"<score-partwise"', 'XML 형식이 올바르지 않습니다'],
  ]) {
    await upload(name, data)
    await expect(`9. ${name} 오류 안내`, `document.querySelector('[role=alert]')?.textContent.includes(${JSON.stringify(message)}) &&
      !${svg} && ${button('시작')}.disabled`)
  }

  await width(1280)
  for (const [name, label] of [['three-four', '3/4'], ['six-eight', '6/8'], ['pickup', '못갖춘마디']]) {
    await upload(`${name}.musicxml`, JSON.stringify(await fixture(name)))
    await expect(`10. ${label} 악보 표시 및 재생 준비`, ready(3))
  }

  // OSMD 로드만 실패시켜 분석 성공 후에도 재생을 막는지 확인하는 테스트.
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Network.setBlockedURLs', { urls: ['*opensheetmusicdisplay*.js*'] })
  await send('Page.reload', { ignoreCache: true })
  await expect('렌더링 실패 테스트를 위한 새 화면 준비', `! ${svg} &&
    Boolean(document.querySelector('input[type=file]'))`)
  analysisResponses.length = 0
  await upload('render-failure.musicxml', JSON.stringify(fourFour))
  await expect('렌더링 실패 안내 및 재생 비활성화', `document.querySelector('[role=alert]')?.textContent
    .includes('악보를 표시할 수 없습니다') && !${svg} && ${button('시작')}.disabled`)
  const responseDeadline = Date.now() + 10000
  while (!analysisResponses.includes(200) && Date.now() < responseDeadline) await delay(30)
  assert.ok(analysisResponses.includes(200), '렌더링 실패와 별개로 실제 분석 API는 200을 반환해야 한다')
  console.log('PASS 렌더링 실패와 독립적으로 분석 API HTTP 200')
}

try {
  await run()
} finally {
  socket.close()
  await fetch(`${debugUrl}/json/close/${tab.id}`)
}
