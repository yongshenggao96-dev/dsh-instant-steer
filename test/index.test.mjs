import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'

function makeHarness() {
  let handler
  const active = []
  const ctx = {
    on(event, fn) {
      if (event === 'agent/inbox/inserted') handler = fn
      return () => {}
    },
    agents: { list: () => active },
  }
  const makeAgent = (status = 'running') => {
    const inbox = {
      nextStep: [],
      nextTurn: [],
      splice(target, start, deleteCount, inserted) {
        const list = target === 'next-turn' ? inbox.nextTurn : inbox.nextStep
        return list.splice(start, deleteCount, ...inserted)
      },
      append(target, message) {
        const list = target === 'next-turn' ? inbox.nextTurn : inbox.nextStep
        list.push(message)
      },
    }
    const agent = { status, inbox }
    active.push(agent)
    return agent
  }
  return { ctx, active, makeAgent, emit: (agent, message) => handler({ agent, message }) }
}

test('promotes a direct user message submitted as queue into nextStep without cancelling', () => {
  const h = makeHarness()
  apply(h.ctx)
  const agent = h.makeAgent()
  let cancelled = 0
  agent.cancel = () => { cancelled++ }
  const message = { id: 'u1', source: { kind: 'user', rpcId: 'rpc-1' } }
  agent.inbox.nextTurn.push(message)
  h.emit(agent, message)
  assert.deepEqual(agent.inbox.nextStep.map((m) => m.id), ['u1'])
  assert.equal(agent.inbox.nextTurn.length, 0)
  assert.equal(cancelled, 0)
})

test('leaves a native steer already on nextStep untouched', () => {
  const h = makeHarness()
  apply(h.ctx)
  const agent = h.makeAgent()
  const message = { id: 'u2', source: { kind: 'user', rpcId: 'rpc-2' } }
  agent.inbox.nextStep.push(message)
  h.emit(agent, message)
  assert.deepEqual(agent.inbox.nextStep.map((m) => m.id), ['u2'])
  assert.equal(agent.inbox.nextTurn.length, 0)
})

test('leaves programmatic and non-user messages alone', () => {
  const h = makeHarness()
  apply(h.ctx)
  const agent = h.makeAgent()
  const questionReply = { id: 'q', source: { kind: 'user-question-reply' } }
  const agentMessage = { id: 'a', source: { kind: 'agent-message' } }
  const planMode = { id: 'p', source: { kind: 'user' } }
  agent.inbox.nextTurn.push(questionReply, agentMessage, planMode)
  for (const m of [questionReply, agentMessage, planMode]) h.emit(agent, m)
  assert.equal(agent.inbox.nextStep.length, 0)
  assert.equal(agent.inbox.nextTurn.length, 3)
})

test('leaves idle-agent prompts on nextTurn', () => {
  const h = makeHarness()
  apply(h.ctx)
  const agent = h.makeAgent('idle')
  const message = { id: 'i', source: { kind: 'user', rpcId: 'rpc-3' } }
  agent.inbox.nextTurn.push(message)
  h.emit(agent, message)
  assert.equal(agent.inbox.nextTurn.length, 1)
  assert.equal(agent.inbox.nextStep.length, 0)
})

test('promotes already queued direct user messages when enabled or reloaded', () => {
  const h = makeHarness()
  const agent = h.makeAgent()
  const message = { id: 'pre', source: { kind: 'user', rpcId: 'rpc-4' } }
  agent.inbox.nextTurn.push(message)
  apply(h.ctx)
  assert.deepEqual(agent.inbox.nextStep.map((m) => m.id), ['pre'])
  assert.equal(agent.inbox.nextTurn.length, 0)
})

test('keeps order when multiple direct messages were queued', () => {
  const h = makeHarness()
  apply(h.ctx)
  const agent = h.makeAgent()
  const m1 = { id: 'm1', source: { kind: 'user', rpcId: 'r1' } }
  const m2 = { id: 'm2', source: { kind: 'user', rpcId: 'r2' } }
  agent.inbox.nextTurn.push(m1, m2)
  h.emit(agent, m1)
  h.emit(agent, m2)
  assert.deepEqual(agent.inbox.nextStep.map((m) => m.id), ['m1', 'm2'])
  assert.equal(agent.inbox.nextTurn.length, 0)
})
