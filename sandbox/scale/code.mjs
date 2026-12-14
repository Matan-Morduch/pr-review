// Small Go, SQL and TypeScript changes that read like real ones. Each kind gives a title and its files; a file knows what its review step says.
import { addedFile } from '../parts.mjs'

const words = (text) => text.split(/[^A-Za-z0-9]+/).filter(Boolean)
export const pascal = (text) => words(text).map((word) => word[0].toUpperCase() + word.slice(1)).join('')
export const camel = (text) => pascal(text).replace(/^./, (letter) => letter.toLowerCase())
export const snake = (text) => words(text).join('_').toLowerCase()
export const kebab = (text) => words(text).join('-').toLowerCase()
export const plural = (text) => (/[^aeiou]y$/.test(text) ? `${text.slice(0, -1)}ies` : /(s|x|ch|sh)$/.test(text) ? `${text}es` : `${text}s`)
export const a = (text) => `${/^[aeio]/i.test(text) ? 'an' : 'a'} ${text}`
const spaced = (type) => type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

// One hunk over the whole file, with every line the two texts share as context.
const edited = (file, before, after) => {
  const shared = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0))
  for (let left = before.length - 1; left >= 0; left -= 1) for (let right = after.length - 1; right >= 0; right -= 1) shared[left][right] = before[left] === after[right] ? shared[left + 1][right + 1] + 1 : Math.max(shared[left + 1][right], shared[left][right + 1])
  const lines = []
  let left = 0
  let right = 0
  while (left < before.length || right < after.length) {
    if (left < before.length && right < after.length && before[left] === after[right]) {
      lines.push(` ${before[left]}`)
      left += 1
      right += 1
    } else if (left < before.length && (right === after.length || shared[left + 1][right] >= shared[left][right + 1])) lines.push(`-${before[(left += 1) - 1]}`)
    else lines.push(`+${after[(right += 1) - 1]}`)
  }
  return { path: file, status: 'modified', patch: `@@ -1,${before.length} +1,${after.length} @@\n${lines.join('\n')}`, content: `${after.join('\n')}\n` }
}

const step = (file, name, why, tag = 'logic') => ({ ...file, step: { name, why, tag } })

const context = (project, part) => {
  const [, pkg, Type, page] = project
  const Part = pascal(part)
  return { pkg, Type, page, part, parts: plural(part), Part, var: camel(part), vars: camel(plural(part)), table: snake(plural(part)), owner: spaced(Type), ownerId: `${camel(Type)}ID`, ownerColumn: `${snake(spaced(Type))}_id`, dir: `services/${pkg}`, web: `apps/web/src/${page}` }
}

const migration = (c, number) =>
  step(
    addedFile(`services/${c.pkg}/migrations/${String(number).padStart(4, '0')}_${c.table}.sql`, [`CREATE TABLE ${c.table} (`, '    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),', '    vendor_id    uuid NOT NULL REFERENCES vendors (id),', `    ${c.ownerColumn} uuid NOT NULL,`, "    state        text NOT NULL DEFAULT 'open',", '    amount_cents bigint NOT NULL CHECK (amount_cents >= 0),', '    created_at   timestamptz NOT NULL DEFAULT now(),', '    updated_at   timestamptz NOT NULL DEFAULT now()', ');', '', `CREATE INDEX ${c.table}_by_vendor ON ${c.table} (vendor_id, state);`]),
    `table ${c.table}`,
    `A new table for ${c.parts}, one row per ${c.part}. The index serves the list of one vendor, which is the only way the page reads it.`,
    'plumbing',
  )
const type = (c) =>
  step(
    addedFile(`${c.dir}/${snake(c.part)}.go`, [`package ${c.pkg}`, '', 'import "time"', '', `// ${c.Part} belongs to one ${c.owner} and never moves to another.`, `type ${c.Part} struct {`, '\tID          string', '\tVendorID    string', `\t${c.Type}ID string`, `\tState       ${c.Part}State`, '\tAmount      Money', '\tCreatedAt   time.Time', '}', '', `type ${c.Part}State string`, '', 'const (', `\t${c.Part}Open   ${c.Part}State = "open"`, `\t${c.Part}Done   ${c.Part}State = "done"`, `\t${c.Part}Failed ${c.Part}State = "failed"`, ')']),
    c.Part,
    `The type of ${a(c.part)} and the three states it can be in. Nothing uses a fourth one: a cancelled ${c.part} is deleted.`,
    'plumbing',
  )
const store = (c) =>
  step(
    addedFile(`${c.dir}/${snake(c.part)}_store.go`, [
      `package ${c.pkg}`, '', 'import (', '\t"context"', '\t"fmt"', '', '\t"anchor/pkg/db"', ')', '', `type ${c.Part}Store struct{ db *db.Pool }`, '', `func New${c.Part}Store(pool *db.Pool) *${c.Part}Store { return &${c.Part}Store{db: pool} }`, '',
      `const insert${c.Part} = \``, `INSERT INTO ${c.table} (vendor_id, ${c.ownerColumn}, amount_cents)`, 'VALUES ($1, $2, $3)', 'RETURNING id, state, created_at`', '',
      `func (s *${c.Part}Store) Create(ctx context.Context, ${c.var} ${c.Part}) (${c.Part}, error) {`, `\trow := s.db.QueryRow(ctx, insert${c.Part}, ${c.var}.VendorID, ${c.var}.${c.Type}ID, ${c.var}.Amount.Cents())`, `\tif err := row.Scan(&${c.var}.ID, &${c.var}.State, &${c.var}.CreatedAt); err != nil {`, `\t\treturn ${c.Part}{}, fmt.Errorf("create ${c.part} of %s: %w", ${c.var}.${c.Type}ID, err)`, '\t}', `\treturn ${c.var}, nil`, '}', '',
      `func (s *${c.Part}Store) OpenOf(ctx context.Context, vendorID string) ([]${c.Part}, error) {`, `\trows, err := s.db.Query(ctx, \`SELECT id, ${c.ownerColumn}, amount_cents FROM ${c.table} WHERE vendor_id = $1 AND state = 'open' ORDER BY created_at\`, vendorID)`, '\tif err != nil {', `\t\treturn nil, fmt.Errorf("open ${c.parts} of %s: %w", vendorID, err)`, '\t}', '\tdefer rows.Close()', `\treturn scan${pascal(c.parts)}(rows)`, '}',
    ]),
    `${c.Part}Store`,
    `Creates ${a(c.part)} and reads the open ones of one vendor, oldest first. Every query takes the vendor id, so one vendor can never read the ${c.parts} of another.`,
  )
const storeTest = (c) =>
  step(
    addedFile(`${c.dir}/${snake(c.part)}_store_test.go`, [
      `package ${c.pkg}`, '', 'import (', '\t"testing"', '', '\t"github.com/stretchr/testify/require"', ')', '',
      `func TestOpenOf_ReturnsOnlyThe${pascal(c.parts)}OfTheVendor(t *testing.T) {`, '\tctx, pool := testdb.New(t)', `\tstore := New${c.Part}Store(pool)`, `\tmine := create${c.Part}(t, store, "vendor-1", usd(4200))`, `\tcreate${c.Part}(t, store, "vendor-2", usd(900))`, '', '\tgot, err := store.OpenOf(ctx, "vendor-1")', '', '\trequire.NoError(t, err)', `\trequire.Equal(t, []${c.Part}{mine}, got)`, '}', '',
      `func TestOpenOf_LeavesOutFinishedOnes(t *testing.T) {`, '\tctx, pool := testdb.New(t)', `\tstore := New${c.Part}Store(pool)`, `\tfinished := create${c.Part}(t, store, "vendor-1", usd(100))`, `\trequire.NoError(t, store.SetState(ctx, finished.ID, ${c.Part}Done))`, '', '\tgot, err := store.OpenOf(ctx, "vendor-1")', '', '\trequire.NoError(t, err)', '\trequire.Empty(t, got)', '}',
    ]),
    `tests of ${c.Part}Store`,
    `Two tests against a real database: another vendor's ${c.parts} stay out, and finished ones too.`,
    'mechanical',
  )
const service = (c) => {
  const head = [`package ${c.pkg}`, '', 'import (', '\t"context"', '\t"fmt"', ')', '', `func (s *Service) Create(ctx context.Context, request CreateRequest) (${c.Type}, error) {`, '\tif err := request.Validate(); err != nil {', `\t\treturn ${c.Type}{}, err`, '\t}', `\tcreated, err := s.store.Create(ctx, request.to${c.Type}())`, '\tif err != nil {', `\t\treturn ${c.Type}{}, fmt.Errorf("create ${c.owner}: %w", err)`, '\t}']
  return step(
    edited(`${c.dir}/service.go`, [...head, '\treturn created, nil', '}'], [
      ...head, `\tif err := s.add${pascal(c.parts)}(ctx, created, request.${pascal(c.parts)}); err != nil {`, `\t\treturn ${c.Type}{}, err`, '\t}', '\treturn created, nil', '}', '',
      `// add${pascal(c.parts)} stops at the first one that fails: the caller runs in one transaction, so nothing half done stays.`, `func (s *Service) add${pascal(c.parts)}(ctx context.Context, owner ${c.Type}, wanted []${c.Part}Request) error {`, '\tfor position, request := range wanted {', `\t\t${c.var} := ${c.Part}{VendorID: owner.VendorID, ${c.Type}ID: owner.ID, Amount: request.Amount}`, `\t\tif _, err := s.${c.vars}.Create(ctx, ${c.var}); err != nil {`, `\t\t\treturn fmt.Errorf("${c.part} %d: %w", position+1, err)`, '\t\t}', '\t}', '\treturn nil', '}',
    ]),
    `Service.Create`,
    `Making a ${c.owner} now also saves its ${c.parts}, in the same transaction. The error names the position in the request, so the page can mark the right line.`,
  )
}
const validate = (c) =>
  step(
    addedFile(`${c.dir}/${snake(c.part)}_request.go`, [
      `package ${c.pkg}`, '', 'import "anchor/pkg/apierr"', '', `const max${pascal(c.parts)} = 200`, '', `type ${c.Part}Request struct {`, '\tAmount Money  `json:"amount"`', '\tReason string `json:"reason"`', '}', '',
      `func (r ${c.Part}Request) Validate() error {`, '\tswitch {', '\tcase r.Amount.IsNegative():', '\t\treturn apierr.Invalid("amount", "must not be negative")', '\tcase r.Amount.IsZero() && r.Reason == "":', '\t\treturn apierr.Invalid("reason", "is needed when the amount is zero")', '\tcase len(r.Reason) > 280:', '\t\treturn apierr.Invalid("reason", "is longer than 280 characters")', '\t}', '\treturn nil', '}',
    ]),
    `${c.Part}Request.Validate`,
    `Refuses ${a(c.part)} with a negative amount, or with no amount and no reason. A zero amount with a reason is fine: support uses it to write something down.`,
  )
const validateTest = (c) =>
  step(
    addedFile(`${c.dir}/${snake(c.part)}_request_test.go`, [`package ${c.pkg}`, '', 'import (', '\t"testing"', '', '\t"github.com/stretchr/testify/require"', ')', '', `func Test${c.Part}Request_Validate(t *testing.T) {`, '\tcases := map[string]struct {', `\t\trequest ${c.Part}Request`, '\t\tfield   string', '\t}{', `\t\t"negative amount":       {${c.Part}Request{Amount: usd(-1)}, "amount"},`, `\t\t"zero without a reason": {${c.Part}Request{}, "reason"},`, `\t\t"zero with a reason":    {${c.Part}Request{Reason: "agreed by phone"}, ""},`, `\t\t"usual amount":          {${c.Part}Request{Amount: usd(12500)}, ""},`, '\t}', '\tfor name, tc := range cases {', '\t\tt.Run(name, func(t *testing.T) {', '\t\t\trequire.Equal(t, tc.field, apierr.FieldOf(tc.request.Validate()))', '\t\t})', '\t}', '}']),
    `tests of ${c.Part}Request`,
    'One row per rule, plus the usual case.',
    'mechanical',
  )
const handler = (c) =>
  step(
    addedFile(`${c.dir}/http/${snake(c.parts)}.go`, [
      'package http', '', 'import (', '\t"net/http"', '', `\t"anchor/services/${c.pkg}"`, '\t"anchor/pkg/auth"', '\t"anchor/pkg/respond"', ')', '', `type ${pascal(c.parts)}Handler struct{ ${c.vars} *${c.pkg}.${c.Part}Store }`, '',
      `// List answers the open ${c.parts} of the vendor who is signed in.`, `func (h *${pascal(c.parts)}Handler) List(w http.ResponseWriter, r *http.Request) {`, '\tvendor, ok := auth.VendorOf(r.Context())', '\tif !ok {', '\t\trespond.Error(w, http.StatusUnauthorized, "sign in first")', '\t\treturn', '\t}', `\tfound, err := h.${c.vars}.OpenOf(r.Context(), vendor.ID)`, '\tif err != nil {', '\t\trespond.Internal(w, r, err)', '\t\treturn', '\t}', `\trespond.JSON(w, http.StatusOK, map[string]any{"${c.vars}": toView(found)})`, '}',
    ]),
    `${pascal(c.parts)}Handler.List`,
    `A new endpoint that lists the open ${c.parts} of the vendor who is signed in. The vendor comes from the session and never from the address.`,
  )
const route = (c) => {
  const before = ['package http', '', 'func Routes(mux *Mux, deps Deps) {', `\tmux.Get("/${kebab(plural(c.owner))}", deps.${c.Type}.List)`, `\tmux.Post("/${kebab(plural(c.owner))}", deps.${c.Type}.Create)`, '}']
  return step(edited(`${c.dir}/http/routes.go`, before, [...before.slice(0, -1), `\tmux.Get("/${kebab(plural(c.owner))}/${kebab(c.parts)}", deps.${pascal(c.parts)}.List)`, '}']), 'Routes', `Registers \`GET /${kebab(plural(c.owner))}/${kebab(c.parts)}\`.`, 'plumbing')
}
const job = (c) =>
  step(
    addedFile(`${c.dir}/jobs/close_${snake(c.parts)}.go`, [
      'package jobs', '', 'import (', '\t"context"', '\t"log/slog"', '\t"time"', ')', '', 'const keepOpenFor = 90 * 24 * time.Hour', '',
      `// Close${pascal(c.parts)} runs every night. It is safe to run twice: a closed one is not found again.`, `func Close${pascal(c.parts)}(ctx context.Context, store ${c.Part}Closer, now time.Time) error {`, '\tfor {', '\t\tclosed, err := store.CloseOlderThan(ctx, now.Add(-keepOpenFor), 500)', '\t\tif err != nil {', '\t\t\treturn err', '\t\t}', `\t\tslog.InfoContext(ctx, "closed old ${c.parts}", "count", closed)`, '\t\tif closed < 500 {', '\t\t\treturn nil', '\t\t}', '\t}', '}',
    ]),
    `Close${pascal(c.parts)}`,
    `Every night it closes ${c.parts} that were open for 90 days, 500 at a time so the table is never locked for long.`,
  )
const event = (c) =>
  step(
    addedFile(`${c.dir}/events.go`, [
      `package ${c.pkg}`, '', 'import (', '\t"context"', '', '\t"anchor/pkg/outbox"', ')', '', `const Topic${c.Part}Changed = "${c.pkg}.${snake(c.part)}.changed"`, '', `type ${c.Part}Changed struct {`, '\tID       string `json:"id"`', '\tVendorID string `json:"vendorId"`', '\tFrom     string `json:"from"`', '\tTo       string `json:"to"`', '}', '',
      `// The event goes through the outbox, so it is sent only when the transaction is saved.`, `func publish${c.Part}(ctx context.Context, tx outbox.Tx, ${c.var} ${c.Part}, from ${c.Part}State) error {`, `\tif from == ${c.var}.State {`, '\t\treturn nil', '\t}', `\treturn outbox.Add(ctx, tx, Topic${c.Part}Changed, ${c.Part}Changed{ID: ${c.var}.ID, VendorID: ${c.var}.VendorID, From: string(from), To: string(${c.var}.State)})`, '}',
    ]),
    `publish${c.Part}`,
    `Tells other services that ${a(c.part)} changed its state. Saving the same state again sends nothing.`,
  )
const onlyOpen = (c) => {
  const before = [`package ${c.pkg}`, '', `func totalOf(list []${c.Part}) Money {`, '\ttotal := Money{}', `\tfor _, ${c.var} := range list {`, `\t\ttotal = total.Add(${c.var}.Amount)`, '\t}', '\treturn total', '}']
  return step(edited(`${c.dir}/total.go`, before, [...before.slice(0, 5), `\t\tif ${c.var}.State == ${c.Part}Failed {`, '\t\t\tcontinue', '\t\t}', ...before.slice(5)]), 'totalOf', `A failed ${c.part} no longer counts in the total. Until now the total was too high by the amount of each failed one.`)
}
const rights = (c) => {
  const before = ['package auth', '', 'var rights = map[Role][]Right{', `\tAdmin:  {Read${c.Type}, Change${c.Type}},`, `\tMember: {Read${c.Type}},`, '}']
  return step(edited(`pkg/auth/${c.pkg}_rights.go`, before, ['package auth', '', 'var rights = map[Role][]Right{', `\tAdmin:  {Read${c.Type}, Change${c.Type}, Change${c.Part}},`, `\tMember: {Read${c.Type}},`, '}', '', `// Change${c.Part} moves money, so a member needs an admin for it.`, `const Change${c.Part} Right = "${c.pkg}.${snake(c.part)}.change"`]), `Change${c.Part}`, `A new right to change ${a(c.part)}. Only admins get it; a member sees the button greyed out with the reason.`)
}
const api = (c) =>
  step(
    addedFile(`${c.web}/api/${c.vars}.ts`, [`import { useQuery } from '@tanstack/react-query'`, `import { api } from '@/lib/api'`, '', `export interface ${c.Part} {`, '  id: string', "  state: 'open' | 'done' | 'failed'", '  amountCents: number', '  currency: string', '  createdAt: string', '}', '', `export const ${c.vars}Key = (vendorId: string) => ['${kebab(c.parts)}', vendorId] as const`, '', `export const use${pascal(c.parts)} = (vendorId: string) =>`, '  useQuery({', `    queryKey: ${c.vars}Key(vendorId),`, `    queryFn: () => api.get<{ ${c.vars}: ${c.Part}[] }>('/${kebab(plural(c.owner))}/${kebab(c.parts)}').then((answer) => answer.${c.vars}),`, '    staleTime: 30_000,', '  })']),
    `use${pascal(c.parts)}`,
    `Loads the ${c.parts} of a vendor and keeps them for 30 seconds.`,
    'plumbing',
  )
const table = (c) =>
  step(
    addedFile(`${c.web}/${c.Part}Table.tsx`, [
      `import { Money } from '@/components/Money'`, `import { EmptyState, StateBadge, Table } from '@/components/ui'`, `import { type ${c.Part}, use${pascal(c.parts)} } from './api/${c.vars}'`, '',
      `export const ${c.Part}Table = ({ vendorId, onOpen }: { vendorId: string; onOpen: (${c.var}: ${c.Part}) => void }) => {`, `  const { data, isLoading, error } = use${pascal(c.parts)}(vendorId)`, `  if (error) return <EmptyState title="The ${c.parts} could not be loaded" hint="Reload the page to try again." />`, `  if (!isLoading && data?.length === 0) return <EmptyState title="No ${c.parts} yet" />`, '  return (', '    <Table busy={isLoading} head={[\'State\', \'Amount\', \'Made on\']}>', `      {data?.map((${c.var}) => (`, `        <tr key={${c.var}.id} onClick={() => onOpen(${c.var})}>`, `          <td><StateBadge state={${c.var}.state} /></td>`, `          <td className="number"><Money cents={${c.var}.amountCents} currency={${c.var}.currency} /></td>`, `          <td>{new Date(${c.var}.createdAt).toLocaleDateString()}</td>`, '        </tr>', '      ))}', '    </Table>', '  )', '}',
    ]),
    `${c.Part}Table`,
    `The table of ${c.parts} on the ${c.owner} page: state, amount and date. A click on a row opens it. An error keeps the rest of the page usable.`,
  )
const form = (c) =>
  step(
    addedFile(`${c.web}/Add${c.Part}Form.tsx`, [
      `import { useState } from 'react'`, `import { useMutation, useQueryClient } from '@tanstack/react-query'`, `import { api, fieldErrorsOf } from '@/lib/api'`, `import { Button, MoneyInput, TextField } from '@/components/ui'`, `import { ${c.vars}Key } from './api/${c.vars}'`, '',
      `export const Add${c.Part}Form = ({ vendorId, onDone }: { vendorId: string; onDone: () => void }) => {`, '  const [amount, setAmount] = useState<number | null>(null)', "  const [reason, setReason] = useState('')", '  const client = useQueryClient()', '  const save = useMutation({', `    mutationFn: () => api.post('/${kebab(plural(c.owner))}/${kebab(c.parts)}', { amount, reason }),`, '    onSuccess: async () => {', `      await client.invalidateQueries({ queryKey: ${c.vars}Key(vendorId) })`, '      onDone()', '    },', '  })', '  const errors = fieldErrorsOf(save.error)', '  return (', '    <form onSubmit={(event) => { event.preventDefault(); save.mutate() }}>', '      <MoneyInput label="Amount" value={amount} onChange={setAmount} error={errors.amount} autoFocus />', '      <TextField label="Reason" value={reason} onChange={setReason} error={errors.reason} maxLength={280} />', `      <Button type="submit" busy={save.isPending} disabled={amount === null}>Add ${c.part}</Button>`, '    </form>', '  )', '}',
    ]),
    `Add${c.Part}Form`,
    `A small form to add ${a(c.part)}. The server checks the fields; its answer is shown next to the field it is about.`,
  )
const formTest = (c) =>
  step(
    addedFile(`${c.web}/Add${c.Part}Form.test.tsx`, [`import { render, screen } from '@testing-library/react'`, `import userEvent from '@testing-library/user-event'`, `import { fakeApi, withProviders } from '@/test/app'`, `import { Add${c.Part}Form } from './Add${c.Part}Form'`, '', `test('shows the reason of the server next to the field', async () => {`, "  fakeApi.post.answersOnce(400, { field: 'reason', message: 'is needed when the amount is zero' })", `  render(withProviders(<Add${c.Part}Form vendorId="v-1" onDone={() => undefined} />))`, "  await userEvent.type(screen.getByLabelText('Amount'), '0')", `  await userEvent.click(screen.getByRole('button', { name: 'Add ${c.part}' }))`, "  expect(await screen.findByText('is needed when the amount is zero')).toBeVisible()", '})']),
    `test of Add${c.Part}Form`,
    'The message of the server is shown at the right field.',
    'mechanical',
  )
const flag = (c) => {
  const before = ['export const FLAGS = {', "  newNavigation: { key: 'new-navigation', default: true },", "  fasterSearch: { key: 'faster-search', default: false },", '} as const']
  return step(edited('packages/flags/src/flags.ts', before, [...before.slice(0, -1), `  ${c.vars}: { key: '${kebab(c.parts)}', default: false },`, '} as const']), `flag ${kebab(c.parts)}`, `A flag that is closed for everybody. The page asks it once, at its route.`, 'plumbing')
}
const page = (c) => {
  const before = [`import { Page } from '@/components/ui'`, `import { ${c.Type}Summary } from './${c.Type}Summary'`, '', `export const ${c.Type}Page = ({ vendorId }: { vendorId: string }) => (`, `  <Page title="${plural(c.owner)[0].toUpperCase()}${plural(c.owner).slice(1)}">`, `    <${c.Type}Summary vendorId={vendorId} />`, '  </Page>', ')']
  return step(edited(`${c.web}/${c.Type}Page.tsx`, before, [before[0], `import { useFlag } from '@anchor/flags'`, before[1], `import { ${c.Part}Table } from './${c.Part}Table'`, '', `export const ${c.Type}Page = ({ vendorId }: { vendorId: string }) => {`, `  const shows${pascal(c.parts)} = useFlag('${c.vars}')`, '  return (', `    ${before[4].trim()}`, `      <${c.Type}Summary vendorId={vendorId} />`, `      {shows${pascal(c.parts)} && <${c.Part}Table vendorId={vendorId} onOpen={() => undefined} />}`, '    </Page>', '  )', '}']), `${c.Type}Page`, `The page shows the new table when the flag is open. Without the flag nothing changes.`)
}
const email = (c) =>
  step(
    addedFile(`services/email/${snake(c.part)}_failed.go`, ['package email', '', 'import "context"', '', `// Send${c.Part}Failed writes once a day at most: a vendor with 40 failures gets one email with a list.`, `func (m *Mailer) Send${c.Part}Failed(ctx context.Context, vendor Vendor, failed []Failure) error {`, '\tif len(failed) == 0 || m.sentToday(ctx, vendor.ID, "'+snake(c.part)+'_failed") {', '\t\treturn nil', '\t}', '\treturn m.send(ctx, Message{', '\t\tTo:       vendor.Email,', `\t\tTemplate: "${kebab(c.part)}-failed",`, '\t\tData:     map[string]any{"name": vendor.Name, "failed": failed, "count": len(failed)},', '\t})', '}']),
    `Send${c.Part}Failed`,
    `One email a day to the vendor with every ${c.part} that failed since the last one.`,
  )
const oneQuery = (c) => {
  const head = [`package ${c.pkg}`, '', 'import "context"', '', `func (s *Service) List(ctx context.Context, vendorID string) ([]${c.Type}View, error) {`, '\tfound, err := s.store.ListOf(ctx, vendorID)', '\tif err != nil {', '\t\treturn nil, err', '\t}']
  return step(
    edited(`${c.dir}/list.go`, [...head, `\tviews := make([]${c.Type}View, 0, len(found))`, '\tfor _, entry := range found {', `\t\t${c.vars}, err := s.${c.vars}.Of(ctx, entry.ID)`, '\t\tif err != nil {', '\t\t\treturn nil, err', '\t\t}', `\t\tviews = append(views, viewOf(entry, ${c.vars}))`, '\t}', '\treturn views, nil', '}'], [
      ...head, `\t${c.vars}, err := s.${c.vars}.OfAll(ctx, idsOf(found))`, '\tif err != nil {', '\t\treturn nil, err', '\t}', `\tviews := make([]${c.Type}View, 0, len(found))`, '\tfor _, entry := range found {', `\t\tviews = append(views, viewOf(entry, ${c.vars}[entry.ID]))`, '\t}', '\treturn views, nil', '}',
    ]),
    'Service.List',
    `Reads the ${c.parts} of the whole list in one query. Before, a list of 200 rows made 201 queries.`,
  )
}
const helpers = (c) => {
  const lines = [`func ${c.var}Label(state ${c.Part}State) string {`, '\tswitch state {', `\tcase ${c.Part}Open:`, '\t\treturn "Open"', `\tcase ${c.Part}Done:`, '\t\treturn "Done"', '\t}', '\treturn "Failed"', '}', '', `func is${c.Part}Old(${c.var} ${c.Part}, now time.Time) bool {`, `\treturn now.Sub(${c.var}.CreatedAt) > keepOpenFor`, '}']
  const head = [`package ${c.pkg}`, '', 'import "time"', '']
  return [
    step(edited(`${c.dir}/helpers.go`, [...head, ...lines, '', 'func today(now time.Time) string { return now.Format("2006-01-02") }'], [...head, 'func today(now time.Time) string { return now.Format("2006-01-02") }']), 'helpers.go', 'The helpers leave this file.', 'mechanical'),
    step(addedFile(`${c.dir}/${snake(c.part)}_helpers.go`, [...head, ...lines]), `${snake(c.part)}_helpers.go`, 'The same two functions, not changed.', 'mechanical'),
  ]
}
const flow = (c) =>
  step(
    addedFile(`e2e/tests/${c.pkg}/${kebab(c.part)}.spec.ts`, [`import { expect, test } from '../fixtures'`, '', `test.describe('${c.parts}', () => {`, `  test('a vendor adds one and sees it in the list', async ({ vendorPage, demo }) => {`, `    const owner = await demo.create${c.Type}()`, `    await vendorPage.goto(\`/${c.page}/\${owner.id}\`)`, `    await vendorPage.getByRole('button', { name: 'Add ${c.part}' }).click()`, "    await vendorPage.getByLabel('Amount').fill('125')", "    await vendorPage.getByLabel('Reason').fill('Agreed by phone')", "    await vendorPage.keyboard.press('Enter')", "    await expect(vendorPage.getByRole('row', { name: /\\$125\\.00/ })).toBeVisible()", '  })', '', `  test('a member without the right sees why the button is grey', async ({ memberPage, demo }) => {`, `    const owner = await demo.create${c.Type}()`, `    await memberPage.goto(\`/${c.page}/\${owner.id}\`)`, `    await expect(memberPage.getByRole('button', { name: 'Add ${c.part}' })).toBeDisabled()`, "    await expect(memberPage.getByText('Ask an admin')).toBeVisible()", '  })', '})']),
    `flow test of ${c.parts}`,
    'Goes through the page as a vendor and as a member without the right.',
    'mechanical',
  )

const KINDS = [
  { lane: 'backend', title: (c) => `Add the ${c.part} table and its store`, files: (c, n) => [migration(c, n), type(c), store(c), storeTest(c)] },
  { lane: 'backend', title: (c) => `Check ${a(c.part)} before it is saved`, files: (c) => [validate(c), validateTest(c)] },
  { lane: 'backend', title: (c) => `Save ${c.parts} together with the ${c.owner}`, files: (c) => [service(c)] },
  { lane: 'backend', title: (c) => `Endpoint that lists the open ${c.parts} of a vendor`, files: (c) => [route(c), handler(c)] },
  { lane: 'frontend', title: (c) => `Load ${c.parts} from the new endpoint`, files: (c) => [api(c)] },
  { lane: 'frontend', title: (c) => `Show ${c.parts} on the ${c.owner} page`, files: (c) => [page(c), table(c), flag(c)] },
  { lane: 'frontend', title: (c) => `Form to add ${a(c.part)}`, files: (c) => [form(c), formTest(c)] },
  { lane: 'backend', title: (c) => `Only admins can change ${a(c.part)}`, files: (c) => [rights(c)] },
  { lane: 'backend', title: (c) => `Tell other services when ${a(c.part)} changes, through the outbox and not directly`, files: (c) => [event(c)] },
  { lane: 'backend', title: (c) => `Close old ${c.parts} every night`, files: (c) => [job(c)] },
  { lane: 'backend', title: (c) => `Email the vendor when ${a(c.part)} fails, once a day at most, with all of them in one list`, files: (c) => [email(c)] },
  { lane: 'backend', title: (c) => `Leave failed ${c.parts} out of the total`, files: (c) => [onlyOpen(c)] },
  { lane: 'backend', title: (c) => `Read ${c.parts} of a list in one query`, files: (c) => [oneQuery(c)] },
  { lane: 'backend', title: (c) => `Move the ${c.part} helpers to their own file`, files: (c) => helpers(c) },
  { lane: 'frontend', title: (c) => `Flow test for ${c.parts}`, files: (c) => [flow(c)] },
]

export const KIND_COUNT = KINDS.length

const bare = (files) => files.map(({ step: _step, ...file }) => file)

// What the pull request at `position` of a project does.
export const changeOf = (project, part, position, number) => {
  const c = context(project, part)
  const kind = KINDS[position % KINDS.length]
  const made = kind.files(c, number)
  return { title: kind.title(c), lane: kind.lane, files: bare(made), steps: made.map((file) => ({ ...file.step, path: file.path })) }
}

// A large pull request: everything about several parts at once.
export const largeChange = (project, parts) => {
  const seen = new Set()
  const made = parts.flatMap((part) => KINDS.flatMap((kind) => kind.files(context(project, part), 12))).filter((file) => !seen.has(file.path) && seen.add(file.path))
  return { title: `${project[2].replace(/([a-z])([A-Z])/g, '$1 $2')}: ${parts.map(plural).join(', ')} in one change, because the old and the new tables cannot live side by side`, lane: 'backend', files: bare(made), steps: made.map((file) => ({ ...file.step, path: file.path })) }
}

const FIXES = {
  backend: (bug, pkg, cause) => [
    edited(`services/${pkg}/${snake(bug).split('_').slice(0, 4).join('_')}.go`, [`package ${pkg}`, '', '// settle decides what is paid and what stays open.', 'func settle(ctx Context, entry Entry) (Result, error) {', '\tamount := entry.Amount.Round(2)', '\tif amount.IsZero() {', '\t\treturn Result{State: Skipped}, nil', '\t}', '\treturn save(ctx, entry.With(amount))', '}'], [`package ${pkg}`, '', '// settle decides what is paid and what stays open.', 'func settle(ctx Context, entry Entry) (Result, error) {', `\t// ${cause}`, '\tamount := entry.Amount.Round(entry.Currency.Decimals)', '\tif amount.IsZero() || entry.State.IsFinal() {', '\t\treturn Result{State: Skipped}, nil', '\t}', '\treturn save(ctx, entry.With(amount))', '}']),
    addedFile(`services/${pkg}/${snake(bug).split('_').slice(0, 4).join('_')}_test.go`, [`package ${pkg}`, '', 'import "testing"', '', `func TestSettle_${pascal(bug).slice(0, 60)}(t *testing.T) {`, '\tentry := entryOf(t, kwd("33.335"))', '', '\tgot, err := settle(testContext(t), entry)', '', '\trequire.NoError(t, err)', '\trequire.Equal(t, kwd("33.335"), got.Amount)', '}']),
  ],
  frontend: (bug, pkg) => [edited(`apps/web/src/${pkg}/Details.tsx`, ['export const Details = ({ entry }: { entry: Entry | null }) => {', '  const label = entry.name', '  return <Row label={label} value={formatDate(entry.date)} />', '}'], ['export const Details = ({ entry }: { entry: Entry | null }) => {', `  if (!entry) return <EmptyState title="Nothing to show here any more" />`, '  return <Row label={entry.displayName} value={formatDay(entry.date, entry.timeZone)} />', '}'])],
}
export const fixOf = (project, [title, , area, cause]) => (FIXES[area] ?? FIXES.backend)(title, project[1], cause)
