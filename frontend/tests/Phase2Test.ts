import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'

type RhythmEvent = [onsetQuarter: number, durationQuarters: number, rest: boolean]
type Measure = {
  index: number
  label: string
  music21Label: string
  startQuarter: number
  durationQuarters: number
  nominalQuarters: number
  events: RhythmEvent[]
}
type Analysis = { measureCount: number; referencePart: string; measures: Measure[] }

const score = document.querySelector<HTMLDivElement>('#score')!
const result = document.querySelector<HTMLPreElement>('#result')!

function requireCondition(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason)
}

function inspect(osmd: OpenSheetMusicDisplay, analysis: Analysis) {
  const instruments = osmd.Sheet.Instruments
  requireCondition(instruments.length === 1 && instruments[0].IdString === analysis.referencePart,
    'reference part')
  const sources = osmd.Sheet.SourceMeasures
  const graphics = osmd.GraphicSheet.MeasureList
  requireCondition(
    analysis.measureCount > 0 && analysis.measureCount === analysis.measures.length &&
    sources.length === analysis.measureCount && graphics.length === sources.length,
    'measure count',
  )
  const origin = score.getBoundingClientRect()
  const groups = new Set<SVGGElement>()
  let expectedStart = 0
  const rows = analysis.measures.map((measure, index) => {
    const source = sources[index]
    const start = source.AbsoluteTimestamp.RealValue * 4
    const duration = source.Duration.RealValue * 4
    requireCondition(
      measure.index === index && source.measureListIndex === index &&
      Number.isFinite(measure.durationQuarters) &&
      measure.durationQuarters > 0 && measure.startQuarter === expectedStart &&
      start === measure.startQuarter && duration === measure.durationQuarters,
      `timeline at ${index}: OSMD ${start}+${duration}`,
    )
    expectedStart += measure.durationQuarters
    const events = source.VerticalSourceStaffEntryContainers.flatMap(container =>
      container.StaffEntries.flatMap(staff =>
        staff.VoiceEntries.flatMap(voice =>
          voice.Notes.map(note => [container.Timestamp.RealValue * 4, note.Length.RealValue * 4, note.isRest()]),
        ),
      ),
    )
    requireCondition(events.length > 0 && JSON.stringify(events) === JSON.stringify(measure.events),
      `rhythm at ${index}: OSMD ${JSON.stringify(events)}`)
    const row = graphics[index]
    requireCondition(row.length === 1 && row[0]?.parentSourceMeasure === source,
      `graphical source at ${index}`)
    const group = row[0].getSVGGElement()
    requireCondition(group?.isConnected && score.contains(group) && !groups.has(group),
      `SVG group at ${index}`)
    groups.add(group)
    const rect = group.getBoundingClientRect()
    requireCondition([rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
      rect.width > 0 && rect.height > 0, `SVG bounds at ${index}`)
    return {
      label: measure.label,
      music21Label: measure.music21Label,
      osmdNumber: source.MeasureNumber,
      start,
      duration,
      nominal: measure.nominalQuarters,
      x: Math.round(rect.left - origin.left),
      y: Math.round(rect.top - origin.top),
    }
  })
  return { rows, groups }
}

async function read(path: string) {
  const response = await fetch(new URL(path, import.meta.url))
  requireCondition(response.ok, `${path}: HTTP ${response.status}`)
  return response
}

async function run() {
  const analysisResponse = await fetch(new URL('./analysis.local', import.meta.url))
  requireCondition(analysisResponse.ok && !analysisResponse.headers.get('content-type')?.includes('text/html'),
    'analysis.local is missing. From the repository root run: backend/.venv/Scripts/python.exe backend/tests/Phase2Test.py')
  const { music21, cases }: { music21: string; cases: Record<string, Analysis> } =
    await analysisResponse.json()
  requireCondition(Object.keys(cases).sort().join(',') === 'four-four,pickup,six-eight,three-four',
    'fixture set')
  const osmd = new OpenSheetMusicDisplay(score, { backend: 'svg', autoResize: false })
  const report = []
  for (const [name, analysis] of Object.entries(cases)) {
    const xml = await (await read(`./fixtures/${name}.musicxml`)).text()
    await osmd.load(xml)
    score.style.width = '1200px'
    osmd.render()
    const wide = inspect(osmd, analysis)
    score.style.width = '340px'
    osmd.render()
    const narrow = inspect(osmd, analysis)
    requireCondition([...wide.groups].every(group => !group.isConnected), `${name}: stale SVG`)
    requireCondition(narrow.rows.some((row, index) => row.y !== wide.rows[index].y),
      `${name}: expected vertical reflow`)

    const rejected = []
    if (name === 'four-four') {
      const [first, second, ...remaining] = analysis.measures
      const invalidCases: [string, Analysis, string][] = [
        ['missing measure', { ...analysis, measures: analysis.measures.slice(1) }, 'measure count'],
        ['same-label swap', {
          ...analysis,
          measures: [{ ...first, events: second.events }, { ...second, events: first.events }, ...remaining],
        }, 'rhythm at 0'],
      ]
      requireCondition(first.label === second.label && first.durationQuarters === second.durationQuarters,
        'swap test requires identical labels and lengths')
      for (const [description, invalid, expectedReason] of invalidCases) {
        try {
          inspect(osmd, invalid)
        } catch (error) {
          requireCondition(error instanceof Error && error.message.startsWith(expectedReason),
            `${description}: ${String(error)}`)
          requireCondition([...narrow.groups].every(group => group.isConnected),
            `${description}: rendered score lost`)
          rejected.push(description)
          continue
        }
        throw new Error(`${description}: mapping should have been rejected`)
      }
    }
    report.push({ name, wide: wide.rows, narrow: narrow.rows, rejected })
  }
  result.textContent = JSON.stringify({ music21, report }, null, 2)
  result.dataset.status = 'passed'
}

run().catch(error => {
  result.textContent = error instanceof Error ? error.stack ?? error.message : String(error)
  result.dataset.status = 'failed'
})
