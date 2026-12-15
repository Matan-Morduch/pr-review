import { describe, expect, it } from 'vitest'
import { cleanNames, nameFor, renamed, withNames } from './names'

describe('names you gave projects', () => {
  it('keep only ticket ids with a short name', () => {
    expect(cleanNames({ 'ANCR-1': ' IWA bugs ', 'ANCR-2': '', bad: 'x', 'ANCR-3': 4, 'ANCR-4': 'a'.repeat(200) })).toEqual({ 'ANCR-1': 'IWA bugs', 'ANCR-4': 'a'.repeat(120) })
    expect(cleanNames(null)).toEqual({})
    expect(cleanNames([1])).toEqual({})
  })
  it('take the place of the title from Linear', () => {
    expect(nameFor({ 'ANCR-1': 'Mine' }, 'ANCR-1', 'From Linear')).toBe('Mine')
    expect(nameFor({}, 'ANCR-1', 'From Linear')).toBe('From Linear')
    expect(nameFor({ 'ANCR-1': 'Mine' }, null, 'From Linear')).toBe('From Linear')
  })
  it('go back to the Linear title when cleared or set to it', () => {
    expect(renamed({ 'ANCR-1': 'Mine' }, 'ANCR-1', '', 'From Linear')).toEqual({})
    expect(renamed({ 'ANCR-1': 'Mine' }, 'ANCR-1', 'From Linear', 'From Linear')).toEqual({})
    expect(renamed({}, 'ANCR-1', 'New', 'From Linear')).toEqual({ 'ANCR-1': 'New' })
  })
})

describe('projects with your names', () => {
  it('rename the project and its sub-tickets, and keep the rest as it was', () => {
    const project = { ticket: 'ANCR-1', title: 'From Linear', tickets: [{ id: 'ANCR-2', title: 'Sub' }, { id: 'ANCR-3', title: 'Other' }] }
    expect(withNames([project], { 'ANCR-1': 'Mine', 'ANCR-2': 'My sub' })).toEqual([{ ticket: 'ANCR-1', title: 'Mine', tickets: [{ id: 'ANCR-2', title: 'My sub' }, { id: 'ANCR-3', title: 'Other' }] }])
    const list = [project]
    expect(withNames(list, {})).toBe(list)
  })
})
