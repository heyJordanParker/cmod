# The states of an answer

The state machine behind [the design](design.md). An answer has one owner at a time.

| State | Where it is | Who writes it | Event | Goes to |
| --- | --- | --- | --- | --- |
| written | the app's draft of that artifact, on every device | the app | Submit | sending. The draft empties in the same step |
| sending | the device's list of sent messages | the app | no answer | sending, under the same `id` |
| sending | | | a refusal | written, with the reason |
| sending | | | the Board takes it | sent. The device forgets it |
| sent | the Board's log | `cmod serve` | "Answer again" | sent, and a new draft that starts from it |
| written | the draft names its version | the app | a newer version | written, on its own version, with a line that opens the newer one |

A refused answer stands in the options again, with the reason, and Submit sends it again. A pick made after the send is in the new draft, so a sent answer never comes back as an unsent one.
