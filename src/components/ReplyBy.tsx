import { useEffect, useId, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useT } from '../i18n'
import { setReplyBy } from '../lib/api'
import { earliestReplyBy } from '../lib/replyBy'

/** Host-only: the last day people can answer. Saves as soon as a day is
 *  picked. Shown when the poll is new and on the host's own poll page, so it
 *  can be moved later. */
export default function ReplyBy({ client, pollId, timezone, value, onChange }: {
  client: SupabaseClient
  pollId: string
  timezone: string
  value: string | null
  onChange: (day: string | null) => void
}) {
  const t = useT()
  const id = useId()
  const [failed, setFailed] = useState(false)
  // Left to the browser while it is being typed in, and put right whenever the
  // saved day changes (cleared, or put back after a failed save).
  const input = useRef<HTMLInputElement>(null)
  const show = (day: string | null) => { if (input.current && input.current.value !== (day ?? '')) input.current.value = day ?? '' }
  useEffect(() => show(value), [value])

  async function save(day: string | null) {
    if (day === value) return
    // The browser's own `min` stops the picker, not typing.
    if (day && day < earliestReplyBy(timezone)) return
    const was = value
    setFailed(false)
    onChange(day)
    try {
      await setReplyBy(client, pollId, day)
    } catch {
      onChange(was)
      setFailed(true)
    }
  }

  return (
    <div className="text-left">
      <label htmlFor={id} className="text-sm font-semibold text-slate-800 dark:text-slate-200">
        {t('poll.reply_by_label')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('poll.optional')}</span>
      </label>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        <input
          id={id}
          ref={input}
          type="date"
          defaultValue={value ?? ''}
          min={earliestReplyBy(timezone)}
          onChange={(e) => { if (e.target.value) void save(e.target.value) }}
          onBlur={(e) => {
            // Emptied means no date; half-typed or already gone means as it was.
            if (!e.target.value && !e.target.validity.badInput) void save(null)
            else show(value)
          }}
          className="h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
        />
        {value && (
          <button type="button" onClick={() => void save(null)} className="u-btn u-btn--quiet u-btn--sm">
            {t('poll.reply_by_clear')}
          </button>
        )}
      </div>
      {failed && <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">{t('poll.reply_by_failed')}</p>}
    </div>
  )
}
