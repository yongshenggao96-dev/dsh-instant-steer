/**
 * DSH Instant Steer — Client half.
 *
 * Lists user follow-ups ("插话") that are still pending in next-step and lets
 * the user edit their text in place or withdraw them before the agent claims
 * and reads them. Mutations go through DSH's own Session remote
 * (`session.updateQueue`), which checks that the occurrence is still pending
 * at the moment of the change. No DOM scraping, no extra host RPC.
 */

window.__ModuleLoader__.load({
  id: 'dsh-instant-steer',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const NS = 'instantSteer'
    const SLOT_ID = 'instant-steer-pending'

    const zh = {
      'dock.aria': '待读取插话',
      'dock.title': '待读取插话',
      'dock.hint': '模型读取前可修改或撤回',
      'action.edit': '修改',
      'action.withdraw': '撤回',
      'action.save': '保存修改',
      'action.cancel': '取消',
      'action.saving': '保存中…',
      'action.withdrawing': '撤回中…',
      'row.attachment': '[附件]',
      'row.mixed': '含附件',
      'edit.aria': '修改插话内容',
      'edit.keyhint': 'Enter 保存 · Shift+Enter 换行 · Esc 取消',
      'edit.unsupported': '这条插话含图片、文件或其他非文本内容，仅支持撤回；撤回后可重新发送',
      'error.gone': '这条插话已被读取或已不在等待队列中',
      'error.empty': '插话内容不能为空',
      'error.onlyText': '修改仅支持纯文本插话',
      'error.network': '操作没有送达，请重试',
      'error.generic': '操作未完成',
    }

    const en = {
      'dock.aria': 'Pending follow-ups',
      'dock.title': 'Pending follow-ups',
      'dock.hint': 'Edit or withdraw before they are read',
      'action.edit': 'Edit',
      'action.withdraw': 'Withdraw',
      'action.save': 'Save changes',
      'action.cancel': 'Cancel',
      'action.saving': 'Saving…',
      'action.withdrawing': 'Withdrawing…',
      'row.attachment': '[Attachment]',
      'row.mixed': 'Has attachments',
      'edit.aria': 'Edit follow-up text',
      'edit.keyhint': 'Enter to save · Shift+Enter for a new line · Esc to cancel',
      'edit.unsupported': 'This follow-up contains images, files, or other non-text content. Withdraw it, then send it again after editing.',
      'error.gone': 'This follow-up was already read or is no longer pending',
      'error.empty': 'Follow-up text cannot be empty',
      'error.onlyText': 'Only plain-text follow-ups can be edited',
      'error.network': 'The action did not reach DSH. Try again.',
      'error.generic': 'Action not completed',
    }

    // ---- pure helpers (also exercised by node tests through __internals) ----

    function messageTextInfo(message) {
      const content = message && message.content
      if (typeof content === 'string') {
        return { text: content, editable: content.trim() !== '', hasNonText: false }
      }
      if (!Array.isArray(content) || content.length === 0) {
        return { text: '', editable: false, hasNonText: false }
      }
      let text = ''
      let allText = true
      let hasNonText = false
      for (const block of content) {
        if (block && block.type === 'text' && typeof block.text === 'string') {
          text += block.text
        } else {
          allText = false
          if (block && block.type !== 'text') hasNonText = true
        }
      }
      return { text, editable: allText && text.trim() !== '', hasNonText }
    }

    function previewText(text) {
      return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : ''
    }

    function collectPendingSteers(inbox) {
      const list = inbox && Array.isArray(inbox['next-step']) ? inbox['next-step'] : []
      const rows = []
      for (const message of list) {
        if (!message || !message.source || message.source.kind !== 'user') continue
        const info = messageTextInfo(message)
        rows.push({
          id: message.id,
          message,
          text: info.text,
          preview: previewText(info.text),
          editable: info.editable,
          hasNonText: info.hasNonText,
        })
      }
      return rows
    }

    function errorMessage(error, t) {
      const code = error && error.code
      if (code === 'session/queue-item-not-found') return t('error.gone')
      if (code === 'session/attachment-invalid') return t('error.onlyText')
      if (error && typeof error.message === 'string' && error.message !== '') return error.message
      return t('error.generic')
    }

    // ---- component-local styles (theme tokens only; no client module imports) ----

    const CSS = `
.isx-dock{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-dock-inset,8px) - var(--dsh-composer-dock-inset,8px));max-width:calc(var(--dsh-composer-card-max-width,760px) - var(--dsh-composer-dock-inset,8px) - var(--dsh-composer-dock-inset,8px));margin:0 auto 8px;padding:0 var(--dsh-composer-dock-inset,8px);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.45}
.isx-panel{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.isx-header{display:flex;align-items:center;gap:8px;min-height:34px;padding:6px 12px;box-sizing:border-box;border-bottom:1px solid var(--dsw-alias-border-l1)}
.isx-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap}
.isx-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:18px}
.isx-hint{margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:12px}
.isx-list{list-style:none;margin:0;padding:0;max-height:200px;overflow-y:auto}
.isx-row{display:flex;align-items:center;gap:8px;min-height:40px;padding:6px 12px;box-sizing:border-box}
.isx-row+.isx-row{box-shadow:inset 0 1px 0 var(--dsw-alias-border-l1)}
.isx-preview{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:13px}
.isx-tag{flex:none;padding:1px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap}
.isx-working{flex:none;color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap}
.isx-actions{display:flex;align-items:center;gap:6px;flex:none}
.isx-button{appearance:none;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:26px;white-space:nowrap;cursor:pointer;transition:background-color .12s ease,border-color .12s ease,color .12s ease}
.isx-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.isx-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.isx-button:disabled{opacity:.45;cursor:default}
.isx-button.isx-danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.isx-button.isx-primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.isx-editing{display:block;padding:10px 12px}
.isx-editor{box-sizing:border-box;display:block;width:100%;min-height:64px;max-height:180px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.5;resize:vertical;outline:none}
.isx-editor:focus{border-color:var(--dsw-alias-brand-primary)}
.isx-editor:disabled{opacity:.65}
.isx-edit-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:8px}
.isx-edit-hint{margin-right:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:11px}
.isx-error{padding:6px 12px;box-sizing:border-box;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-state-error-primary);font-size:12px;overflow-wrap:anywhere}
@media (max-width:640px){.isx-hint,.isx-edit-hint{display:none}.isx-row{padding:6px 10px}.isx-header{padding:6px 10px}}
@media (prefers-reduced-motion:reduce){.isx-button{transition:none}}
`

    function PendingSteerDock({ useProjection, mutatePendingSteer, t }) {
      const inbox = useProjection('inbox')
      const rows = useMemo(() => collectPendingSteers(inbox), [inbox])
      const [editing, setEditing] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)

      // If the edited message is claimed/withdrawn elsewhere, drop the editor.
      useEffect(() => {
        if (editing !== null && !rows.some((row) => row.id === editing.id)) setEditing(null)
      }, [rows, editing])

      // Once nothing is pending, clear transient UI state so the next batch starts clean.
      useEffect(() => {
        if (rows.length === 0 && (editing !== null || error !== null || busy)) {
          setEditing(null)
          setError(null)
          if (busy) setBusy(false)
        }
      }, [rows.length, editing, error, busy])

      const mutate = useCallback(async (id, action) => {
        if (busy) return false
        setBusy(true)
        setError(null)
        try {
          const result = await mutatePendingSteer(id, action)
          if (result && result.ok === true) return true
          setError(errorMessage(result && result.error, t))
          return false
        } catch (_failure) {
          setError(t('error.network'))
          return false
        } finally {
          setBusy(false)
        }
      }, [busy, mutatePendingSteer, t])

      const beginEdit = useCallback((row) => {
        if (busy || !row.editable) return
        setError(null)
        setEditing({ id: row.id, text: row.text })
      }, [busy])

      const cancelEdit = useCallback(() => {
        if (busy) return
        setEditing(null)
        setError(null)
      }, [busy])

      const saveEdit = useCallback(async () => {
        if (editing === null || busy) return
        if (editing.text.trim() === '') {
          setError(t('error.empty'))
          return
        }
        const current = rows.find((row) => row.id === editing.id)
        if (current !== undefined && current.text === editing.text) {
          setEditing(null)
          return
        }
        const ok = await mutate(editing.id, { kind: 'edit', content: [{ type: 'text', text: editing.text }] })
        if (ok) setEditing(null)
      }, [busy, editing, mutate, rows, t])

      const withdraw = useCallback((row) => {
        if (busy) return
        void mutate(row.id, { kind: 'remove' })
      }, [busy, mutate])

      if (rows.length === 0) return null

      const onEditorKeyDown = (event) => {
        if (event.key === 'Escape') {
          if (!busy) cancelEdit()
          return
        }
        if (event.key !== 'Enter' || event.shiftKey) return
        const composing = (event.nativeEvent && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229))
        if (composing) return
        event.preventDefault()
        void saveEdit()
      }

      const list = rows.map((row) => {
        if (editing !== null && editing.id === row.id) {
          const lines = editing.text.split('\n').length
          return h('li', { key: row.id, className: 'isx-row isx-editing' },
            h('textarea', {
              className: 'isx-editor',
              'aria-label': t('edit.aria'),
              value: editing.text,
              rows: Math.min(8, Math.max(3, lines)),
              autoFocus: true,
              disabled: busy,
              spellCheck: false,
              onChange: (event) => {
                const value = event.currentTarget.value
                setEditing((current) => current !== null && current.id === row.id ? { ...current, text: value } : current)
              },
              onKeyDown: onEditorKeyDown,
            }),
            h('div', { className: 'isx-edit-actions' },
              h('span', { className: 'isx-edit-hint' }, t('edit.keyhint')),
              h('button', {
                type: 'button',
                className: 'isx-button',
                disabled: busy,
                onClick: cancelEdit,
              }, t('action.cancel')),
              h('button', {
                type: 'button',
                className: 'isx-button isx-primary',
                disabled: busy || editing.text.trim() === '',
                onClick: () => { void saveEdit() },
              }, busy ? t('action.saving') : t('action.save')),
            ),
          )
        }

        return h('li', { key: row.id, className: 'isx-row' },
          h('span', {
            className: 'isx-preview',
            title: row.preview || (row.hasNonText ? t('row.attachment') : ''),
          }, row.preview || (row.hasNonText ? t('row.attachment') : '')),
          row.hasNonText ? h('span', { className: 'isx-tag' }, t('row.mixed')) : null,
          busy ? h('span', { className: 'isx-working', role: 'status' }, t('row.working')) : null,
          h('div', { className: 'isx-actions' },
            h('button', {
              type: 'button',
              className: 'isx-button',
              disabled: busy || !row.editable,
              title: row.editable ? t('edit.aria') : t('edit.unsupported'),
              'aria-label': `${t('action.edit')}：${row.preview || t('row.attachment')}`,
              onClick: () => beginEdit(row),
            }, t('action.edit')),
            h('button', {
              type: 'button',
              className: 'isx-button isx-danger',
              disabled: busy,
              title: t('action.withdraw'),
              'aria-label': `${t('action.withdraw')}：${row.preview || t('row.attachment')}`,
              onClick: () => withdraw(row),
            }, t('action.withdraw')),
          ),
        )
      })

      return h(React.Fragment, null,
        h('style', { key: 'style' }, CSS),
        h('section', {
          key: 'dock',
          className: 'isx-dock',
          'data-instant-steer-dock': '',
          'aria-label': t('dock.aria'),
        },
          h('div', { className: 'isx-panel' },
            h('div', { className: 'isx-header' },
              h('span', { className: 'isx-title' }, t('dock.title')),
              h('span', { className: 'isx-count', 'aria-label': String(rows.length) }, String(rows.length)),
              h('span', { className: 'isx-hint' }, t('dock.hint')),
            ),
            h('ul', { className: 'isx-list' }, list),
            error !== null ? h('div', { className: 'isx-error', role: 'alert' }, error) : null,
          ),
        ),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'instant-steer: client dictionary')

      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: SLOT_ID,
        order: 25,
        locale: NS,
        inject: (sessionId) => ({
          mutatePendingSteer: (itemId, action) => ctx.remote.session.updateQueue({ sessionId, itemId, action }),
        }),
      }, PendingSteerDock))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote:session'],
      apply,
      __internals: { collectPendingSteers, messageTextInfo, previewText, errorMessage },
    }
  },
})
