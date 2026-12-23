#!/usr/bin/env node
// The only push a preview fix run may make: HEAD of the current folder to the PR branch the app named, as a fast-forward.
// The app sets PR_REVIEW_PUSH_BRANCH on the run's command line; the run's own git has pushes turned off.
const { spawnSync } = require('child_process')

const branch = process.env.PR_REVIEW_PUSH_BRANCH || ''
const fail = (why) => {
  process.stderr.write(`push-pr-branch: ${why}\n`)
  process.exit(1)
}
if (!/^(?![-/.])[A-Za-z0-9._/-]{1,200}$/.test(branch) || branch.includes('..') || branch.endsWith('/') || ['main', 'master'].includes(branch)) fail('no pushable branch was set for this run')
if (process.argv.length > 2) fail('it takes no arguments: it always pushes HEAD to ' + branch)

// The run's setting that blocks pushes is dropped here, for this one push.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(name)))
const git = (...args) => spawnSync('git', args, { encoding: 'utf8', env })
const said = (result) => `${result.stdout || ''}${result.stderr || ''}`.trim()

const fetched = git('fetch', 'origin', `refs/heads/${branch}`)
if (fetched.status !== 0) fail(`could not fetch ${branch}: ${said(fetched)}`)
if (git('merge-base', '--is-ancestor', 'FETCH_HEAD', 'HEAD').status !== 0) fail(`${branch} moved on GitHub: rebase on origin/${branch} first, then run this again`)
const pushed = git('push', 'origin', `HEAD:refs/heads/${branch}`)
if (pushed.status !== 0) fail(`the push was refused: ${said(pushed)}`)
const sha = git('rev-parse', 'HEAD').stdout.trim()
process.stdout.write(`pushed ${sha} to ${branch}\n`)
