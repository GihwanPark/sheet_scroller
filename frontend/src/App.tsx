import { useEffect, useState } from 'react'
import './App.css'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

type HealthStatus = 'pending' | 'ok' | 'error'

const statusMessage: Record<HealthStatus, string> = {
  pending: 'API 연결 확인 중…',
  ok: 'API 연결 성공',
  error: 'API 연결에 실패했습니다.',
}

function App() {
  const [status, setStatus] = useState<HealthStatus>('pending')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!apiBaseUrl) return

    const controller = new AbortController()

    async function checkHealth(baseUrl: string) {
      try {
        const url = new URL(`${baseUrl.replace(/\/+$/, '')}/api/health`)
        const response = await fetch(url, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)

        const body: unknown = await response.json()
        if (!body || typeof body !== 'object' || !('status' in body) || body.status !== 'ok') {
          throw new Error('Unexpected health response')
        }

        if (!controller.signal.aborted) setStatus('ok')
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error('API health check failed', error)
          setStatus('error')
        }
      }
    }

    void checkHealth(apiBaseUrl)
    return () => controller.abort()
  }, [attempt])

  return (
    <main className="health-panel">
      <h1>드럼 악보 자동 스크롤</h1>
      <p role="status">
        {apiBaseUrl ? statusMessage[status] : 'API 연결 주소가 아직 설정되지 않았습니다.'}
      </p>
      {apiBaseUrl && status === 'error' && (
        <button type="button" onClick={() => {
          setStatus('pending')
          setAttempt(attempt + 1)
        }}>
          다시 확인
        </button>
      )}
    </main>
  )
}

export default App
