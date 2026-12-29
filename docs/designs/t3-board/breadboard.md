# Wiring

### Breadboard

| # | Place | Description |
|---|---|---|
| P1 | T3 | Current conversation |
| P2 | Board | Original thread |
| P3 | cmod serve | Device receiving a change |

| # | Place | Component | UI affordance | Control | Wires Out | Returns To |
|---|---|---|---|---|---|---|
| U1 | P1 | Shell | join | type | N1 | U1 |
| U2 | P2 | Composer | mention | post | N2 | U3 |
| U3 | P1 | Queue | Board event | render | U4 | P1 |
| U4 | P1 | Shell | reply | type | N5 | U2 |

| # | Place | Component | Code affordance | Control | Wires Out | Returns To |
|---|---|---|---|---|---|---|
| N1 | P1 | Program | join and registerAgent | call | S1, S2 | U1 |
| N2 | P2 | route.ts | inbox.heard and wakesOf | write | S1, S3 | U2 |
| N3 | P3 | Database | onChange and recovery | observe | S3, N4 | P3 |
| N4 | P3 | Program | deliver and t3_thread_send | call | S2, U3 | N3 |
| N5 | P1 | CLI | callerOf and reply | call | S1, N2 | U2 |

| # | Place | Store | Description |
|---|---|---|---|
| S1 | P2 | Board | Account, posts and reader state |
| S2 | P1 | Mod data and secrets | Thread binding and OAuth credentials |
| S3 | P3 | Board | Selected event and acceptance |

