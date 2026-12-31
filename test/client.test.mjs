import assert from 'node:assert/strict'
import test from 'node:test'

let definition
globalThis.window = {
  __ModuleLoader__: {
    load(def) {
      definition = def
    },
  },
}
await import('../client.js')

const plugin = definition.factory((name) => {
  if (name === 'react') return {}
  throw new Error(`unexpected client module: ${name}`)
})
const { collectPendingSteers, messageTextInfo, previewText, errorMessage } = plugin.__internals

const user = (id, content, rpcId = `rpc-${id}`) => ({
  id,
  content,
  source: { kind: 'user', rpcId },
})

test('lists only pending user follow-ups from next-step, in order', () => {
  const inbox = {
    'next-turn': [user('queued', [{ type: 'text', text: 'queued' }])],
    'next-step': [
      user('a', [{ type: 'text', text: '补充一' }]),
      { id: 'ctx', content: [{ type: 'text', text: 'runtime' }], source: { kind: 'runtime-context' } },
      user('b', [{ type: 'text', text: '补充二' }], 'rpc-b'),
      { id: 'agent', content: [{ type: 'text', text: 'parent' }], source: { kind: 'agent-message' } },
    ],
  }
  const rows = collectPendingSteers(inbox)
  assert.deepEqual(rows.map((row) => row.id), ['a', 'b'])
  assert.deepEqual(rows.map((row) => row.preview), ['补充一', '补充二'])
  assert.equal(rows.every((row) => row.editable), true)
  assert.deepEqual(collectPendingSteers(undefined), [])
})

test('plain text stays editable while mixed attachments are withdraw-only', () => {
  assert.deepEqual(collectPendingSteers({ 'next-step': [user('t', [{ type: 'text', text: '第一段\n第二段' }])] })[0].editable, true)
  const mixed = collectPendingSteers({
    'next-step': [user('m', [{ type: 'text', text: '看这张图' }, { type: 'image', attachment: {} }])],
  })[0]
  assert.equal(mixed.editable, false)
  assert.equal(mixed.hasNonText, true)
  assert.equal(mixed.text, '看这张图')
  const empty = collectPendingSteers({ 'next-step': [user('e', [{ type: 'text', text: '   ' }])] })[0]
  assert.equal(empty.editable, false)
  assert.equal(empty.hasNonText, false)
})

test('message text extraction joins text blocks and normalizes preview whitespace', () => {
  const info = messageTextInfo({ content: [{ type: 'text', text: 'a\n' }, { type: 'text', text: ' b' }] })
  assert.deepEqual(info, { text: 'a\n b', editable: true, hasNonText: false })
  assert.equal(previewText('  a\n\n b  '), 'a b')
  assert.equal(messageTextInfo({ content: [] }).editable, false)
})

test('remote errors map to friendly localized messages', () => {
  const t = (key) => `[${key}]`
  assert.equal(errorMessage({ code: 'session/queue-item-not-found' }, t), '[error.gone]')
  assert.equal(errorMessage({ code: 'session/attachment-invalid' }, t), '[error.onlyText]')
  assert.equal(errorMessage({ code: 'gateway/oops', message: 'oops' }, t), 'oops')
  assert.equal(errorMessage(undefined, t), '[error.generic]')
})

test('apply registers the next-step dock and routes mutations through session.updateQueue', async () => {
  let slot
  let disposeCount = 0
  const remoteCalls = []
  const ctx = {
    locale: {
      register(ns, dictionaries) {
        assert.equal(ns, 'instantSteer')
        assert.ok(dictionaries.zh['action.withdraw'])
        assert.ok(dictionaries.en['action.withdraw'])
        return () => { disposeCount += 1 }
      },
    },
    effect(fn, label) {
      assert.equal(label, 'instant-steer: client dictionary')
      fn()
    },
    slots: {
      inject(owner, register) {
        assert.equal(owner, 'conversation.input.dock')
        register()
      },
      register(options, component) {
        slot = { options, component }
        return () => {}
      },
    },
    remote: {
      session: {
        async updateQueue(request) {
          remoteCalls.push(request)
          return { ok: true, value: { accepted: true } }
        },
      },
    },
  }
  plugin.apply(ctx)
  assert.ok(plugin.inject.includes('remote:session'))
  assert.equal(slot.options.name, 'conversation.input.dock')
  assert.equal(slot.options.id, 'instant-steer-pending')
  assert.equal(typeof slot.component, 'function')

  const injected = slot.options.inject('session-1')
  await injected.mutatePendingSteer('msg-1', { kind: 'edit', content: [{ type: 'text', text: '改好的补充' }] })
  await injected.mutatePendingSteer('msg-2', { kind: 'remove' })
  assert.deepEqual(remoteCalls, [
    { sessionId: 'session-1', itemId: 'msg-1', action: { kind: 'edit', content: [{ type: 'text', text: '改好的补充' }] } },
    { sessionId: 'session-1', itemId: 'msg-2', action: { kind: 'remove' } },
  ])
  assert.equal(disposeCount, 0)
})
