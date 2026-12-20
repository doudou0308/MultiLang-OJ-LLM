const $ = id => document.getElementById(id)
const apiRoot = '/api/v2'
const exercisePicker = $('exercise-picker')
const authorPicker = $('author-picker')
const source = $('source')
const language = $('language')
const form = $('author-form')
const authorFields = $('author-fields')
const cases = $('cases')

const templates = {
  JAVA: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner input = new Scanner(System.in);\n        // 在这里读取输入并输出结果。\n    }\n}\n',
  C: '#include <stdio.h>\n\nint main(void) {\n    /* 在这里读取输入并输出结果。 */\n    return 0;\n}\n',
  CPP: '#include <iostream>\n\nint main() {\n    // 在这里读取输入并输出结果。\n    return 0;\n}\n',
}
const verdicts = {
  ACCEPTED: '通过', WRONG_OUTPUT: '输出不匹配', COMPILE_ERROR: '编译失败',
  TIME_LIMIT: '运行超时', OUTPUT_LIMIT: '输出超限', RUNTIME_ERROR: '运行错误',
}
const utf8 = new TextEncoder()
const drafts = new Map()
const trialInputs = new Map()
const trialInput = $('trial-input')
let draftKey = ''
let currentExercise = ''
let authorExercise = ''
let busy = false
let navigated = 0
let authorRevision = 0
let historyRevision = 0
let resultRevision = 0

async function request(path, { method = 'GET', data } = {}) {
  const response = await fetch(apiRoot + path, {
    method,
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.message || '请求失败（HTTP ' + response.status + '）')
  }
  return response.json()
}

function node(tag, text, className) {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  if (className) item.className = className
  return item
}

function error(message = '') {
  $('app-error').textContent = message
  $('app-error').hidden = !message
}

function guarded(task) {
  return async () => {
    error()
    try { await task() } catch (failure) { error(failure.message) }
  }
}

function updateButtons() {
  $('try').disabled = $('submit').disabled = busy || !currentExercise
}

function savedDraft(key) {
  if (drafts.has(key)) return drafts.get(key)
  try {
    return localStorage.getItem('local-judge/draft/' + key)
  } catch {
    return null
  }
}

function saveDraft() {
  if (!draftKey) return
  drafts.set(draftKey, source.value)
  try {
    localStorage.setItem('local-judge/draft/' + draftKey, source.value)
  } catch {
    // The in-memory draft still works when browser storage is unavailable.
  }
}

function setSource(slug) {
  draftKey = slug ? slug + '/' + language.value : ''
  source.value = draftKey ? savedDraft(draftKey) ?? templates[language.value] : ''
  source.disabled = !slug
}

function exerciseOption(entry) {
  return new Option(entry.title + (entry.archived ? '（已归档）' : ''), entry.slug)
}

function options(picker, entries, placeholder, preferred) {
  picker.replaceChildren(new Option(placeholder, ''))
  for (const entry of entries) picker.add(exerciseOption(entry))
  picker.value = entries.some(entry => entry.slug === preferred) ? preferred : ''
}

async function catalog(changedSlug) {
  const entries = await request('/exercises')
  const selected = exercisePicker.value
  options(exercisePicker, entries, entries.length ? '请选择题目' : '暂无题目', selected)
  if (!exercisePicker.value && entries.length) exercisePicker.value = entries[0].slug
  if (exercisePicker.value === selected && selected && changedSlug && changedSlug !== selected) return
  await openExercise()
}

async function openExercise() {
  const revision = ++navigated
  const slug = exercisePicker.value
  currentExercise = ''
  $('exercise-title').textContent = slug ? '正在加载题目…' : '暂无题目'
  $('limits').textContent = ''
  $('statement').textContent = ''
  $('examples').replaceChildren()
  $('result').replaceChildren()
  trialInput.value = ''
  trialInput.disabled = true
  $('history').replaceChildren()
  setSource('')
  updateButtons()
  if (!slug) return
  let exercise
  try {
    exercise = await request('/exercises/' + encodeURIComponent(slug))
  } catch (failure) {
    if (revision === navigated) {
      $('exercise-title').textContent = '题目加载失败'
      throw failure
    }
    return
  }
  if (revision !== navigated) return
  currentExercise = slug
  $('exercise-title').textContent = exercise.title
  $('limits').textContent = exercise.policy.timeMs + ' ms / 用例 · ' +
    (exercise.policy.comparison === 'TOKENS' ? '忽略分隔空白差异' : '逐字符比较')
  $('statement').textContent = exercise.statement
  for (const [i, entry] of exercise.examples.entries()) {
    const box = node('section', undefined, 'example')
    box.append(node('h3', '示例 ' + (i + 1)), node('span', '输入', 'muted'), node('pre', entry.input),
      node('span', '输出', 'muted'), node('pre', entry.expected))
    const useInput = node('button', '用此输入自测')
    useInput.type = 'button'
    useInput.addEventListener('click', () => {
      trialInput.value = entry.input
      trialInput.dispatchEvent(new Event('input'))
      trialInput.focus()
    })
    box.append(useInput)
    $('examples').append(box)
  }
  trialInput.value = trialInputs.get(slug) ?? exercise.examples[0]?.input ?? ''
  trialInput.disabled = false
  setSource(slug)
  updateButtons()
  await refreshHistory()
}

function showResult(report, trial = false, id) {
  const host = $('result')
  host.replaceChildren()
  const caption = trial && report.verdict === 'ACCEPTED' ? '自测运行成功' : verdicts[report.verdict]
  host.append(node('h3', (id ? '提交 #' + id + ' · ' : '') + caption))
  if (report.compilerMessage) host.append(node('pre', report.compilerMessage))
  for (const check of report.checks) {
    const section = node('section', undefined, 'check')
    const label = trial ? '自测' : check.example ? '示例用例' : '隐藏用例'
    section.append(node('p', label + ' #' + check.position + ' · ' +
      (trial && check.verdict === 'ACCEPTED' ? '运行成功' : verdicts[check.verdict]) + ' · ' + check.elapsedMs + ' ms'))
    if (check.example && check.output) section.append(node('pre', check.output))
    host.append(section)
  }
}

async function refreshHistory() {
  const revision = ++historyRevision
  const slug = currentExercise
  if (!slug) return
  const navigation = navigated
  const isCurrent = () => revision === historyRevision && navigation === navigated
  let list
  try {
    list = await request('/attempts?exercise=' + encodeURIComponent(slug))
  } catch (failure) {
    if (isCurrent()) throw failure
    return
  }
  if (!isCurrent()) return
  $('history').replaceChildren()
  if (!list.length) $('history').append(node('li', '这道题还没有提交。', 'muted'))
  for (const entry of list) {
    const row = node('li')
    const button = node('button', '#' + entry.id + ' · ' + entry.language + ' · ' + verdicts[entry.verdict])
    button.type = 'button'
    button.addEventListener('click', async () => {
      const navigationAtClick = navigated
      const selection = ++resultRevision
      const isCurrent = () => navigated === navigationAtClick && selection === resultRevision
      error()
      try {
        const detail = await request('/attempts/' + entry.id)
        if (!isCurrent()) return
        showResult(detail.result, false, detail.summary.id)
        const oldSource = node('details')
        oldSource.append(node('summary', '查看当时提交的源代码'), node('pre', detail.source))
        $('result').append(oldSource)
      } catch (failure) {
        if (isCurrent()) error(failure.message)
      }
    })
    row.append(button, node('time', new Date(entry.submittedAt).toLocaleString()))
    $('history').append(row)
  }
}

async function run(trial) {
  if (busy || !currentExercise) return
  const slug = currentExercise
  const revision = navigated
  const selection = ++resultRevision
  const body = { language: language.value, source: source.value }
  if (trial) body.input = trialInput.value
  let validation
  if (utf8.encode(body.source).length > 32000) validation = '源代码不能超过 32000 字节。'
  else if (trial && utf8.encode(body.input).length > 8192) validation = '自测输入不能超过 8192 字节。'
  if (validation) {
    $('result').replaceChildren(node('p', validation, 'error'))
    return
  }
  busy = true
  updateButtons()
  $('result').replaceChildren(node('p', trial ? '正在运行自测…' : '正在编译和评测…'))
  try {
    const response = await request('/exercises/' + encodeURIComponent(slug) + (trial ? '/trials' : '/attempts'),
      { method: 'POST', data: body })
    if (revision === navigated && selection === resultRevision) {
      showResult(trial ? response : response.result, trial, response.summary?.id)
    }
    if (revision === navigated && !trial) {
      try {
        await refreshHistory()
      } catch (failure) {
        if (revision === navigated) error('提交已保存，刷新历史失败：' + failure.message)
      }
    }
  } catch (failure) {
    if (revision === navigated && selection === resultRevision) {
      $('result').replaceChildren(node('p', failure.message, 'error'))
    }
  } finally {
    busy = false
    updateButtons()
  }
}

function field(name) {
  return form.elements.namedItem(name)
}

function updateCaseControls() {
  $('add-case').disabled = cases.children.length >= 20
  for (const [index, row] of Array.from(cases.children).entries()) {
    row.querySelector('legend').textContent = '用例 ' + (index + 1)
    row.querySelector('[data-remove]').disabled = cases.children.length <= 1
  }
}

function addCase(data = {}) {
  if (cases.children.length >= 20) return
  const row = $('case-template').content.firstElementChild.cloneNode(true)
  row.querySelector('[name=input]').value = data.input ?? ''
  row.querySelector('[name=expected]').value = data.expected ?? ''
  row.querySelector('[name=example]').checked = data.example ?? false
  row.querySelector('[data-remove]').addEventListener('click', () => {
    if (cases.children.length <= 1) return
    row.remove()
    updateCaseControls()
  })
  cases.append(row)
  updateCaseControls()
}

async function openAuthor() {
  const revision = ++authorRevision
  const slug = authorPicker.value
  authorFields.disabled = true
  $('author-status').textContent = ''
  try {
    const draft = slug ? await request('/authoring/exercises/' + encodeURIComponent(slug)) : null
    if (revision !== authorRevision) return
    authorExercise = slug
    form.reset()
    field('slug').readOnly = !!slug
    $('archive-label').hidden = !slug
    cases.replaceChildren()
    if (draft) {
      for (const key of ['slug', 'title', 'statement']) field(key).value = draft[key]
      field('archived').checked = draft.archived
      field('time').value = draft.policy.timeMs
      field('output').value = draft.policy.outputBytes
      field('comparison').value = draft.policy.comparison
      for (const entry of draft.cases) addCase(entry)
    } else {
      addCase({ example: true })
    }
    authorFields.disabled = false
  } catch (failure) {
    if (revision === authorRevision) throw failure
  }
}

async function authorCatalog(preferred = authorPicker.value) {
  options(authorPicker, await request('/authoring/exercises'), '新建题目', preferred)
  await openAuthor()
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (authorFields.disabled) return
  const payload = {
    slug: field('slug').value.trim(), title: field('title').value.trim(), statement: field('statement').value,
    archived: field('archived').checked,
    policy: { timeMs: Number(field('time').value), outputBytes: Number(field('output').value),
      comparison: field('comparison').value },
    cases: Array.from(cases.children, row => ({ input: row.querySelector('[name=input]').value,
      expected: row.querySelector('[name=expected]').value, example: row.querySelector('[name=example]').checked })),
  }
  if (utf8.encode(payload.statement).length > 30000) {
    $('author-status').textContent = '题目说明不能超过 30000 字节。'
    field('statement').focus()
    return
  }
  for (const [index, entry] of payload.cases.entries()) {
    for (const [name, label] of [['input', '标准输入'], ['expected', '期望输出']]) {
      if (utf8.encode(entry[name]).length <= 8192) continue
      $('author-status').textContent = '用例 ' + (index + 1) + ' 的' + label + '不能超过 8192 字节。'
      cases.children[index].querySelector('[name=' + name + ']').focus()
      return
    }
  }
  authorFields.disabled = true
  authorPicker.disabled = true
  try {
    const saved = await request('/authoring/exercises' + (authorExercise ? '/' + encodeURIComponent(authorExercise) : ''),
      { method: authorExercise ? 'PUT' : 'POST', data: payload })
    const existing = Array.from(authorPicker.options).find(option => option.value === saved.slug)
    const option = exerciseOption(saved)
    if (existing) existing.replaceWith(option)
    else authorPicker.add(option)
    authorPicker.value = saved.slug
    authorExercise = saved.slug
    field('slug').value = saved.slug
    field('slug').readOnly = true
    $('archive-label').hidden = false
    $('author-status').textContent = '已保存。'
    try {
      await catalog(saved.slug)
    } catch (failure) {
      $('author-status').textContent = '已保存，刷新练习工作区失败：' + failure.message
    }
  } catch (failure) {
    $('author-status').textContent = failure.message
  } finally {
    authorFields.disabled = false
    authorPicker.disabled = false
  }
})

for (const button of document.querySelectorAll('[data-pane]')) {
  button.addEventListener('click', guarded(async () => {
    for (const tab of document.querySelectorAll('[data-pane]')) {
      tab.setAttribute('aria-pressed', String(tab === button))
      $(tab.dataset.pane).hidden = tab !== button
    }
    if (button.dataset.pane === 'author' && !cases.children.length) await authorCatalog()
  }))
}
exercisePicker.addEventListener('change', guarded(openExercise))
authorPicker.addEventListener('change', guarded(openAuthor))
source.addEventListener('input', saveDraft)
language.addEventListener('change', () => setSource(currentExercise))
trialInput.addEventListener('input', () => {
  if (currentExercise) trialInputs.set(currentExercise, trialInput.value)
})
$('try').addEventListener('click', () => run(true))
$('submit').addEventListener('click', () => run(false))
$('refresh').addEventListener('click', guarded(refreshHistory))
$('add-case').addEventListener('click', () => addCase())
guarded(() => catalog())()

