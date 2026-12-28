/**
 * DSH Instant Steer.
 *
 * DSH 0.3/0.4 normally delivers a steer only at the next model-step boundary,
 * while a message submitted as queue waits for the next turn. That makes a
 * renderer still using the default queue behavior wait until the entire task
 * finishes. This plugin upgrades explicit client user messages arriving while
 * the agent is running from nextTurn to nextStep, without cancelling the
 * current generation. The running loop picks the message up at its very next
 * step boundary; already-steered messages are left untouched.
 *
 * Programmatic steers (question replies, parent/child agent messages, hooks,
 * plan-mode command handlers) do not carry a client rpcId and are left alone.
 */

export const name = 'instant-steer'
export const inject = ['agents']

export function apply(ctx) {
  const promote = (agent, message) => {
    const source = message?.source
    if (source?.kind !== 'user' || typeof source.rpcId !== 'string') return
    if (agent?.status !== 'running') return
    // A real steer is already on nextStep; native DSH handles it at the next
    // model-step boundary. Only queued messages need promotion.
    const index = agent.inbox.nextTurn.findIndex((item) => item.id === message.id)
    if (index < 0) return
    if (agent.inbox.nextStep.some((item) => item.id === message.id)) return
    // Move the exact existing message synchronously, so no new model request
    // is started and the current in-flight generation remains undisturbed.
    const removed = agent.inbox.splice('next-turn', index, 1, [])
    const moved = removed.find((item) => item.id === message.id)
    if (moved === undefined) return
    agent.inbox.append('next-step', moved)
  }

  ctx.on('agent/inbox/inserted', ({ agent, message }) => { promote(agent, message) })

  // Also promote already-queued direct user messages when the plugin is
  // enabled/reloaded while a turn is running.
  for (const agent of ctx.agents.list()) {
    if (agent.status !== 'running') continue
    for (const message of [...agent.inbox.nextTurn]) promote(agent, message)
  }
}
