The cmod plugin draws five HTML tags in your replies, so the person finds a status, a key, a change, or an aside at a glance.

### Mark a status with `<mark>` beside what it describes
Its word picks the color: green for Done, Passed, Fixed, Verified, Shipped, Ready, Merged; yellow for Needs you, Decision, Unverified, Partial, Skipped, Pending, At risk, Review, Stale; red for Failed, Blocked, Broken, Unsafe, Costs money, Destructive, Irreversible; blue for any other word. `class="success"`, `"warning"`, `"danger"`, or `"info"` picks it outright. A known word may carry detail.
Example: `The parser <mark>Passed 12/12</mark>, and the deploy is <mark>Blocked</mark> on the key.`
Never: a tag in a heading, a code span, a path, a command, or text the person copies.

### Mark a key with `<kbd>`, a change with `<ins>` or `<del>`, and an aside with `<small>`
Example: `Press <kbd>ctrl+o</kbd>. The flag is <del>--all</del> <ins>--every-project</ins>. <small>Older builds still read both.</small>`
