const utterance = document.querySelector('#utterance')
const run = document.querySelector('#run')
const statusText = document.querySelector('#statusText')
const statusMode = document.querySelector('#statusMode')
const lastDomain = document.querySelector('#lastDomain')
const lastAdapter = document.querySelector('#lastAdapter')
const lastSafety = document.querySelector('#lastSafety')
const spoken = document.querySelector('#spoken')
const badges = document.querySelector('#badges')
const details = document.querySelector('#details')
const historyList = document.querySelector('#history')
const copyJson = document.querySelector('#copyJson')
const copySpoken = document.querySelector('#copySpoken')
const tabs = document.querySelectorAll('[data-tab]')
const samples = document.querySelectorAll('[data-example]')

let latestResult = null
const history = []

function pretty(value) {
  if (value === undefined || value === null || value === '') return '—'
  return String(value)
}

function setBusy(isBusy) {
  run.disabled = isBusy
  run.textContent = isBusy ? 'Routing…' : 'Handle request'
  statusText.textContent = isBusy ? 'Routing locally through /api/handle…' : 'Ready for local routing.'
}

function badge(label, tone = 'safe') {
  const item = document.createElement('span')
  item.className = 'badge'
  item.dataset.tone = tone
  item.textContent = label
  return item
}

function renderBadges(result) {
  badges.replaceChildren(
    badge(`domain: ${result.request?.domain ?? 'unknown'}`),
    badge(`adapter: ${result.adapter ?? 'router'}`),
    badge(result.requiresConfirmation ? 'needs confirmation' : 'voice-safe response', result.requiresConfirmation ? 'warn' : 'safe'),
    ...(result.blockedReason ? [badge('blocked before adapter', 'hot')] : []),
  )
}

function renderDomainCards(result) {
  const fields = [
    ['Project', result.request?.projectSlug],
    ['Character', result.request?.characterSlug],
    ['Dream', result.request?.dreamSlug],
    ['Art prompt', result.request?.artPrompt],
    ['Music target', result.request?.musicTarget],
    ['Intent', result.request?.userIntent],
  ]

  details.replaceChildren(...fields.map(([label, value]) => {
    const card = document.createElement('article')
    card.className = 'domain-card'
    card.innerHTML = `<div class="label"></div><div class="value"></div>`
    card.querySelector('.label').textContent = label
    card.querySelector('.value').textContent = pretty(value)
    return card
  }))
}

function renderHistory() {
  historyList.replaceChildren(...history.slice(0, 8).map((item) => {
    const button = document.createElement('button')
    button.className = 'history-card'
    button.innerHTML = '<strong></strong><span></span>'
    button.querySelector('strong').textContent = `${item.result.request?.domain ?? 'unknown'} → ${item.result.adapter}`
    button.querySelector('span').textContent = item.text
    button.addEventListener('click', () => {
      utterance.value = item.text
      renderResult(item.result, false)
    })
    return button
  }))
}

function renderResult(result, saveHistory = true) {
  latestResult = result
  statusMode.textContent = result.requiresConfirmation ? 'Draft / clarify' : 'Voice response'
  lastDomain.textContent = result.request?.domain ?? 'unknown'
  lastAdapter.textContent = result.adapter ?? 'router'
  lastSafety.textContent = result.blockedReason ? 'Blocked' : result.requiresConfirmation ? 'Review' : 'Safe'
  spoken.textContent = result.spokenText || 'No spoken response.'
  renderBadges(result)
  renderDomainCards(result)
  renderActiveTab()

  if (saveHistory) {
    history.unshift({ text: utterance.value, result })
    renderHistory()
  }
}

function renderActiveTab() {
  const active = document.querySelector('[data-tab].active')?.dataset.tab ?? 'transcript'

  if (!latestResult) {
    details.textContent = 'No request handled yet.'
    return
  }

  if (active === 'json') {
    details.className = 'codebox'
    details.textContent = JSON.stringify(latestResult, null, 2)
    return
  }

  if (active === 'transcript') {
    details.className = 'codebox'
    details.textContent = latestResult.transcriptText || latestResult.spokenText || 'No transcript.'
    return
  }

  details.className = 'domain-grid'
  renderDomainCards(latestResult)
}

async function handle() {
  setBusy(true)

  try {
    const response = await fetch('/api/handle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: utterance.value }),
    })

    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Request failed')
    renderResult(result)
    statusText.textContent = 'Handled locally. No external adapter was called.'
  } catch (error) {
    statusText.textContent = error instanceof Error ? error.message : 'Request failed.'
  } finally {
    setBusy(false)
  }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const item of tabs) item.classList.remove('active')
    tab.classList.add('active')
    renderActiveTab()
  })
}

for (const button of samples) {
  button.addEventListener('click', () => {
    utterance.value = button.dataset.example
    handle()
  })
}

copyJson.addEventListener('click', async () => {
  if (!latestResult) return
  await navigator.clipboard.writeText(JSON.stringify(latestResult, null, 2))
  statusText.textContent = 'Copied JSON to clipboard.'
})

copySpoken.addEventListener('click', async () => {
  if (!latestResult) return
  await navigator.clipboard.writeText(latestResult.spokenText ?? '')
  statusText.textContent = 'Copied spoken response to clipboard.'
})

run.addEventListener('click', handle)
utterance.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') handle()
})

renderHistory()
