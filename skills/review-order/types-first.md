## Experimental: data types are approved last

These rules REPLACE what step 5 says about types, and add to steps 3 and 4.

A struct, class, interface or enum cannot be judged where it is declared: it is only right or wrong in the
light of the code that writes and reads its fields. So the reviewer approves a changed type after the code
that uses it.

For every changed **data type** with three or more fields or members, make ONE **approval section** —
`"kind": "approval"`. Place it after the last section, in reading order, that uses any field of the type.
Its ranges are the whole type declaration, contiguous, never split, followed by the type's plumbing
(below).
Title: `<Type> — approve the shape`. `what`: what one value of this type stands for in the domain, and what
to check now that every field has been seen in use. `"parent": null`.

**Only data types are approved last.** A data type is a value of the domain: its fields are set in one
function and read in another (`PricingSetup`, `Target`, a request or response body). A **service type** —
a handler, repository, controller, registry or fake, or the interface of one, whose fields are
collaborators — gets no approval section and no plumbing section. Its declaration and constructor go into
the section of its first method in reading order, above that method. An interface that only gained
methods rides with the first implementation of a new method.

Wiring that only passes a new collaborator along (app registries, test apps, fakes answering "not
implemented") is one section, `Wiring`, after the last behaviour section.

Do NOT add a separate overview or read-only section for a type. The declaration appears in exactly one
section.

No other section may claim any line of a data type's declaration — do not hand single fields to the
functions that use them.

Types with fewer than three fields, constants and error values keep the normal rule: they ride with the
first function that uses them (errors: with the function that raises them).

**Plumbing goes last, with the shape.** A function that only copies, builds, exposes or serialises fields
and takes no decision — `Clone`, copy constructors, plain constructors, getters and setters, `String`, JSON
glue — is plumbing. A data type's plumbing goes INTO its approval section, after the declaration: one step
shows the shape and how it is built and copied. Make a separate `<Type> — plumbing` section, right before
the approval section, only when the plumbing is over about 40 lines. A test builder file is always one whole section of its own (see step 5), placed
right before the approval section of the type it builds. Never let a walk through `Clone` be the reviewer's
first sight of a type.

**Behaviour before mechanics at the top level too.** Among roots, those that take decisions (create,
change, validate, refuse) come before roots that are plumbing.

Give every section a `"kind"`: `"approval"`, or `"code"` for everything else. Also give `"defines"`: the
names this section declares (functions, methods, types), bare names without receiver or package, e.g.
`["PricingSetupOf"]`.
