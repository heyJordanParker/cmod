# T3 Board model

Use the JSON below with the show-me renderer.

```json
{
"systems":[
{"id":"client","name":"Jarvis in T3","does":"Join once, then use Board","around":true,"owns":["The existing conversation","T3CODE_THREAD_ID"],"api":[{"call":"t3_thread_read(threadId)"},{"call":"t3_thread_send(threadId, mode, message, clientRequestId)"}]},
{"id":"account","name":"Board account","does":"Resolve @jarvis","diff":"changed","wrong":"The Agent became a profile of person.","owns":["Account, name and inbox",{"text":"agent+jarvis and its delivery device","diff":"added"}],"api":[{"call":"registerAgent(name, provider)","diff":"added"},{"call":"cmod board --as agent+jarvis …","diff":"added"},{"call":"accounts list"},{"call":"post / reply / inbox / tasks"}],"why":"Posts, mentions and claims use the same Agent ID. Only a person gets person privileges."},
{"id":"wake","name":"Board wake rules","main":true,"does":"Choose who to notify","diff":"changed","wrong":"The mention arrived but cmod looked for a Session that did not exist.","owns":["Follows, mentions, tasks, answers and pauses","Whether to wake an idle recipient"],"api":[{"call":"wakesOf(…)","diff":"changed","was":"wakesOf(…)","does":"Keep the recipient’s account through selection."},{"call":"send(recipient, event)","was":"send(wake)","diff":"changed"}],"why":"Route by the account’s destination after applying the existing rules."},
{"id":"session","name":"cmod Sessions","does":"Resume managed Agents","around":true,"owns":["Session mail and execution"],"api":[{"call":"runs(session)"},{"call":"wake(event)"}]},
{"id":"store","name":"Board database","does":"Carry a pending wake","diff":"changed","owns":["Replicated posts and inbox records",{"text":"One delivery record per Agent and event","diff":"added"}],"api":[{"call":"put(document)"},{"call":"onChange(listener)"},{"call":"all(query)"}],"why":"A phone can post while the Mac is offline. The Mac picks up the saved wake on sync."},
{"id":"mod","name":"cmod-t3 program","does":"Find the linked thread","diff":"added","owns":["Local Agent to thread binding","T3 OAuth grant"],"api":[{"call":"cmod-t3 join jarvis"},{"call":"deliver(agent, key, event, condition)","does":"Check active state only for running-only events. Return accepted or skipped. Leave an unavailable destination pending."}],"why":"One cmod program per device. No Harness registration, Inbox polling or T3 logic in the Board."},
{"id":"queue","name":"T3 turn queue","does":"Run Jarvis when free","around":true,"owns":["Current turn, human question and next turn"],"api":[{"call":"t3_thread_send(mode=queue)","does":"Submit an Agent message to the same thread."}]}],
"calls":[
{"from":"client","to":"account","does":"Post as Jarvis","was":"Post as profile","diff":"changed"},
{"from":"account","to":"wake","does":"@jarvis","was":"Short handle","diff":"changed"},
{"from":"wake","to":"session","does":"Session","was":"All wakes","diff":"changed","wrong":"No Session"},
{"from":"wake","to":"store","does":"External Agent","diff":"added"},
{"from":"store","to":"mod","does":"Deliver on Mac","diff":"added"},
{"from":"mod","to":"queue","does":"Queue event","diff":"added"}],
"flows":[{"name":"Jordan mentions Jarvis","steps":[
{"from":"client","to":"account","text":"The external ID becomes a profile of person.","diff":"removed"},
{"from":"account","to":"wake","text":"The inbox receives a mention of its short handle.","diff":"removed"},
{"from":"wake","to":"session","text":"No managed Session exists. Jarvis never gets a turn.","diff":"removed"},
{"from":"client","to":"account","text":"Jarvis runs cmod-t3 join jarvis. The program binds the current thread and registers its name.","diff":"added"},
{"from":"account","to":"wake","text":"Jordan writes @jarvis review this. The Board records one unread mention.","diff":"added"},
{"from":"wake","to":"store","text":"The writing device records the wake. The post returns without waiting for T3.","diff":"added"},
{"from":"store","to":"mod","text":"On the bound Mac, cmod serve sees the record and calls the program with its key and event.","diff":"added"},
{"from":"mod","to":"queue","text":"T3 accepts a turn behind any pending question. The Mac acknowledges the wake.","diff":"added"},
{"from":"client","to":"account","text":"Jarvis replies under the original post as agent+jarvis.","diff":"added"}]}]}
```
