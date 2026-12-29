import { useState } from 'react'
import type {
  AgentStatus,
  Prompt,
  PromptOption,
  ReplyAction,
  ReplyKey,
  ReplyRequest,
} from '../shared/types'
import { KEY_LABELS } from './ReplyControls'
import type { ReplyResult } from './replyApi'

export type SendReply = (address: string, request: ReplyRequest) => Promise<ReplyResult>

interface Pending {
  fingerprint: string
  message: string
  action: ReplyAction
}

interface Draft {
  kind: string
  text: string
}

interface TextSend {
  action: ReplyAction
  confirmFirst: boolean
}

export interface ReplyFlow {
  busy: boolean
  notice: string | null
  announcement: string | null
  confirming: Pending | null
  draftFor(kind: string): string
  editDraft(kind: string, text: string): void
  submit(action: ReplyAction): Promise<void>
  confirm(message: string, action: ReplyAction): void
  cancel(): void
  pickOption(option: PromptOption): void
  pressKey(key: ReplyKey): void
  sendText(send: TextSend, value: string): void
}

interface ReplyFlowArgs {
  address: string
  name: string
  prompt: Prompt
  status: AgentStatus
  send: SendReply
  onSent: () => void
  onPromptChanged: (prompt: Prompt) => void
}

const CHANGED = 'The prompt changed, here is the new one'
const NO_DRAFT: Draft = { kind: '', text: '' }

export function isDraftScreen(status: AgentStatus): boolean {
  return status === 'idle' || status === 'done'
}

export function useReplyFlow(args: ReplyFlowArgs): ReplyFlow {
  const { address, name, prompt, status, send, onSent, onPromptChanged } = args
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [draft, setDraft] = useState<Draft>(NO_DRAFT)
  const fingerprint = prompt.kind === 'none' ? null : prompt.fingerprint

  function settle(result: ReplyResult) {
    setBusy(false)
    if (result.kind === 'sent') {
      setDraft(NO_DRAFT)
      setAnnouncement('Sent')
      onSent()
    } else if (result.kind === 'unsure') {
      setNotice(result.message)
      onSent()
    } else if (result.kind === 'prompt_changed') {
      setNotice(CHANGED)
      onPromptChanged(result.prompt)
    } else if (result.kind === 'error') {
      setNotice(result.message)
    }
  }

  async function submit(action: ReplyAction) {
    if (fingerprint === null) return
    setBusy(true)
    setPending(null)
    setNotice(null)
    setAnnouncement(null)
    const result = await send(address, { replyId: crypto.randomUUID(), fingerprint, action })
    if (result.kind !== 'reloading') settle(result)
  }

  function confirm(message: string, action: ReplyAction) {
    if (fingerprint === null) return
    setNotice(null)
    setPending({ fingerprint, message, action })
  }

  function pickOption(option: PromptOption) {
    const action: ReplyAction = { type: 'option', n: option.n }
    if (option.approving) {
      confirm(
        `Send "${option.label}" to ${name}? It will run the request shown in the output above.`,
        action
      )
    } else {
      void submit(action)
    }
  }

  function pressKey(key: ReplyKey) {
    const action: ReplyAction = { type: 'keys', keys: [key] }
    if (key === 'esc' && !isDraftScreen(status)) {
      void submit(action)
      return
    }
    const risk =
      key === 'esc'
        ? 'If this session is still running, Esc interrupts it'
        : 'This screen may be asking for permission'
    confirm(`Send "${KEY_LABELS[key]}" to ${name}? ${risk}; check the output above.`, action)
  }

  function sendText({ action, confirmFirst }: TextSend, value: string) {
    if (confirmFirst) {
      confirm(
        `Send "${value}" and press Enter in ${name}? This screen may be asking for permission; check the output above.`,
        action
      )
    } else {
      void submit(action)
    }
  }

  return {
    busy,
    notice,
    announcement,
    confirming: pending !== null && pending.fingerprint === fingerprint ? pending : null,
    draftFor: (kind) => (draft.kind === kind ? draft.text : ''),
    editDraft: (kind, text) => setDraft({ kind, text }),
    submit,
    confirm,
    cancel: () => setPending(null),
    pickOption,
    pressKey,
    sendText,
  }
}
