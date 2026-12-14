const token = document.querySelector('#localToken')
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
const character = document.querySelector('#character')
const characterChat = document.querySelector('#characterChat')
const voice = document.querySelector('#voice')
const preset = document.querySelector('#preset')
const voiceStatus = document.querySelector('#voiceStatus')
const synth = window.speechSynthesis
const presets = {
  natural: { rate: 1, pitch: 1 },
  gentle: { rate: 0.85, pitch: 0.95 },
  bright: { rate: 1.1, pitch: 1.15 },
  storyteller: { rate: 0.9, pitch: 0.85 },
}
function rememberVoice() {
  try { localStorage.setItem('serendipity-voice-preference', JSON.stringify({ voice: voice.value, preset: preset.value })) } catch {}
}
let savedVoice = {}
try { savedVoice = JSON.parse(localStorage.getItem('serendipity-voice-preference') || '{}') || {} } catch {}
if (Object.hasOwn(presets, savedVoice.preset)) preset.value = savedVoice.preset
function refreshVoices() {
  const previous = voice.value || savedVoice.voice
  voice.replaceChildren(new Option('Choose a local voice', ''))
  for (const item of synth?.getVoices().filter(v => v.localService === true) ?? []) {
    voice.add(new Option(item.name + ' (' + item.lang + ')', item.voiceURI))
  }
  if ([...voice.options].some(option => option.value === previous)) voice.value = previous
  if (voice.options.length === 1) voiceStatus.textContent = 'No confirmed local browser voices available. Use the Windows app.'
}
refreshVoices()
synth?.addEventListener('voiceschanged', refreshVoices)
voice.addEventListener('change', rememberVoice)
preset.addEventListener('change', rememberVoice)
async function playLocal(text) {
  const selected = synth?.getVoices().find(v => v.localService === true && v.voiceURI === voice.value)
  if (!selected || !text) { voiceStatus.textContent = 'Choose an available local voice and a reply first.'; return }
  try {
    const response = await fetch('/api/listening', { headers: { authorization: 'Bearer ' + token.value } })
    if (!response.ok) throw Error('Connect with your local credential first.')
    const listener = await response.json()
    if (listener.source && listener.source !== 'idle') throw Error('Pause native or browser listening before playing audio.')
    const utter = new SpeechSynthesisUtterance(text)
    utter.voice = selected
    utter.lang = selected.lang
    Object.assign(utter, presets[preset.value] || presets.natural)
    utter.onend = () => { voiceStatus.textContent = 'Playback complete.' }
    utter.onerror = () => { voiceStatus.textContent = 'Local voice playback failed.' }
    synth.cancel()
    synth.speak(utter)
    voiceStatus.textContent = 'Playing local voice.'
  } catch (error) { voiceStatus.textContent = error instanceof Error ? error.message : 'Playback unavailable.' }
}
document.querySelector('#previewVoice').addEventListener('click', () => playLocal('Hello, I am your Serendipity voice.'))
document.querySelector('#readReply').addEventListener('click', () => playLocal(latestResult?.spokenText))
document.querySelector('#stopVoice').addEventListener('click', () => { synth?.cancel(); voiceStatus.textContent = 'Playback stopped.' })
document.querySelector('#loadCharacters').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/characters', { headers: { authorization: 'Bearer ' + token.value } })
    if (!response.ok) throw Error('Could not load the public character catalog. Check the local credential and connection.')
    const result = await response.json()
    character.replaceChildren(new Option('Default assistant / commands', ''))
    for (const item of result.characters) character.add(new Option(item.name, item.slug))
    setStatus(result.characters.length + ' public characters available.')
  } catch (error) { setStatus(error instanceof Error ? error.message : 'Catalog unavailable.') }
})

let latestResult = null
let activeReply = 0
const history = []

function pretty(value) {
  if (value === undefined || value === null || value === '') return '—'
  return String(value)
}

function setBusy(isBusy) {
  run.disabled = isBusy
  run.textContent = isBusy ? 'Routing…' : 'Handle request'
  if (isBusy) statusText.textContent = 'Routing locally through /api/handle…'
}

function setStatus(message) {
  statusText.textContent = message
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

function createFieldCard(label, value) {
  const card = document.createElement('article')
  card.className = 'domain-card'

  const labelEl = document.createElement('div')
  labelEl.className = 'label'
  labelEl.textContent = label

  const valueEl = document.createElement('div')
  valueEl.className = 'value'
  valueEl.textContent = pretty(value)

  card.append(labelEl, valueEl)
  return card
}

function renderFieldCards(result) {
  const fields = [
    ['Project', result.request?.projectSlug],
    ['Character', result.request?.characterSlug],
    ['Dream', result.request?.dreamSlug],
    ['Art prompt', result.request?.artPrompt],
    ['Music target', result.request?.musicTarget],
    ['Intent', result.request?.userIntent],
  ]

  details.replaceChildren(...fields.map(([label, value]) => createFieldCard(label, value)))
}

function renderHistory() {
  if (history.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'hint'
    empty.textContent = 'No routed requests yet.'
    historyList.replaceChildren(empty)
    return
  }

  historyList.replaceChildren(...history.slice(0, 8).map((item) => {
    const button = document.createElement('button')
    button.className = 'history-card'

    const title = document.createElement('strong')
    title.textContent = `${item.result.request?.domain ?? 'unknown'} → ${item.result.adapter}`

    const text = document.createElement('span')
    text.textContent = item.text

    button.append(title, text)
    button.addEventListener('click', () => {
      utterance.value = item.text
      activeReply++
      renderResult(item.result, false)
      setStatus('Restored a previous local result.')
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
  renderActiveTab()

  if (saveHistory) {
    history.unshift({ text: utterance.value, result })
    renderHistory()
  }
}

function renderActiveTab() {
  const active = document.querySelector('[data-tab].active')?.dataset.tab ?? 'transcript'

  if (!latestResult) {
    details.className = 'codebox'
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
  renderFieldCards(latestResult)
}

async function followReply(requestId, generation, initial, credential) {
  const until = Date.now() + 4 * 60_000
  let previous = initial
  while (generation === activeReply && token.value === credential && Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 1000))
    if (generation !== activeReply || token.value !== credential) return
    try {
      const response = await fetch('/api/replies/' + requestId, {
        headers: { authorization: 'Bearer ' + credential }, signal: AbortSignal.timeout(3500),
      })
      if (generation !== activeReply || token.value !== credential) return
      if (response.status === 401 || response.status === 404) {
        setStatus('Reply session ended. Check the existing TextJob; do not resend automatically.')
        return
      }
      if (!response.ok) continue
      const result = await response.json()
      if (generation !== activeReply || token.value !== credential) return
      const item = history.find(entry => entry.result === previous)
      if (item) item.result = result
      previous = result
      renderResult(result, false)
      renderHistory()
      if (result.textJob?.state !== 'queued') {
        setStatus(result.textJob?.state === 'done' ? 'Reply received. Read reply to play your selected local voice.' : 'Text job did not complete.')
        return
      }
      setStatus('Waiting for the local text worker…')
    } catch { /* Keep following the existing receipt on transient errors. */ }
  }
  if (generation === activeReply && token.value === credential)
    setStatus('Reply wait expired. The durable TextJob remains in Kind Robots.')
}

async function handle() {
  if (run.disabled) return
  const generation = ++activeReply
  const credential = token.value
  const requestId = crypto.randomUUID()
  setBusy(true)

  try {
    let text = utterance.value.trim()
    if (!text) throw Error('Enter a message first.')
    if (characterChat.checked) {
      if (!character.value) throw Error('Select a character first.')
      text = 'Serendipity: ask ' + character.value + ' ' + text.replace(/^serendipity\\s*:\\s*/i, '')
    } else if (!/^serendipity\\s*:/i.test(text)) text = 'Serendipity: ' + text
    const response = await fetch('/api/handle', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential },
      body: JSON.stringify({ text, requestId, createdAt: Date.now() }),
    })

    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Request failed')
    if (generation !== activeReply || token.value !== credential) return
    renderResult(result)
    if (result.textJob?.state === 'queued') {
      setStatus('Waiting for the local text worker…')
      void followReply(requestId, generation, result, credential)
    } else setStatus('Runtime replied.')
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Request failed.')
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
    characterChat.checked = false
    handle()
  })
}

copyJson.addEventListener('click', async () => {
  if (!latestResult) {
    setStatus('Route a request before copying JSON.')
    return
  }
  await navigator.clipboard.writeText(JSON.stringify(latestResult, null, 2))
  setStatus('Copied JSON to clipboard.')
})

copySpoken.addEventListener('click', async () => {
  if (!latestResult) {
    setStatus('Route a request before copying spoken text.')
    return
  }
  await navigator.clipboard.writeText(latestResult.spokenText ?? '')
  setStatus('Copied spoken response to clipboard.')
})

run.addEventListener('click', handle)
utterance.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') handle()
})

renderHistory()


// Explicit activation every page session. Persist the preference only;
// never silently reserve a GPU on startup or store a local credential.
const dedicatedButton = document.querySelector('#dedicatedMode')
const dedicatedStatus = document.querySelector('#dedicatedStatus')
const conversationClient = crypto.randomUUID()
let conversationCredential = ''
let conversationTimer
let conversationActive = false
let conversationBusy = false
try {
  if (localStorage.getItem('serendipity-dedicated-preference') === 'true')
    dedicatedStatus.textContent = 'Dedicated preferred. Enable to request a new window.'
} catch {}
async function conversationAction(action, credential) {
  const response = await fetch('/api/conversation', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential },
    body: JSON.stringify({ action, clientId: conversationClient }),
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) throw Error('Conversation request unavailable or owned by another session.')
  return response.json()
}
function showConversation(active, message) {
  conversationActive = active
  dedicatedButton.setAttribute('aria-pressed', String(active))
  dedicatedButton.textContent = active ? 'Return to shared GPU' : 'Enable dedicated conversation'
  dedicatedStatus.textContent = message
}
function scheduleConversationRenewal() {
  clearTimeout(conversationTimer)
  conversationTimer = setTimeout(async () => {
    if (!conversationActive) return
    if (document.hidden || token.value !== conversationCredential) {
      showConversation(false, 'Reservation renewal stopped; scheduler will release after expiry.')
      return
    }
    conversationBusy = true
    dedicatedButton.disabled = true
    try {
      const result = await conversationAction('renew', conversationCredential)
      if (!result.requested) throw Error('Reservation expired')
      showConversation(true, 'Dedicated requested: awaiting safe GPU handoff or warm batch.')
      scheduleConversationRenewal()
    } catch {
      showConversation(false, 'Reservation renewal failed; returning to shared mode after expiry.')
    } finally {
      conversationBusy = false
      dedicatedButton.disabled = false
    }
  }, 10_000)
}
dedicatedButton.addEventListener('click', async () => {
  if (conversationBusy) return
  clearTimeout(conversationTimer)
  conversationBusy = true
  dedicatedButton.disabled = true
  const enable = !conversationActive
  try {
    if (enable) {
      conversationCredential = token.value
      const result = await conversationAction('acquire', conversationCredential)
      if (!result.requested) throw Error('Reservation unavailable')
      showConversation(true, 'Dedicated requested: awaiting safe GPU handoff or warm batch.')
      scheduleConversationRenewal()
    } else {
      await conversationAction('release', conversationCredential)
      showConversation(false, 'Shared mode requested. Running inference will finish safely.')
    }
    try { localStorage.setItem('serendipity-dedicated-preference', String(enable)) } catch {}
  } catch (error) {
    showConversation(false, error instanceof Error ? error.message : 'Reservation unavailable.')
  } finally {
    dedicatedButton.disabled = false
    conversationBusy = false
  }
})
