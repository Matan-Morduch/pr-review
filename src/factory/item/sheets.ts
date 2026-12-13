import { useState } from 'react'
import type { RowResult } from '../rowRun'

// One sheet is one key: a click sent twice never writes twice.
export const useSheetKey = (what: string): string => useState(() => `${what}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)[0]

export const RESULT_TONE = { waiting: undefined, running: 'moving', done: 'done', failed: 'stopped' } as const
export const resultText = (result: RowResult, done = 'Finished') => (result.state === 'failed' ? `Failed · ${result.note}` : result.state === 'running' ? 'Working…' : done)
