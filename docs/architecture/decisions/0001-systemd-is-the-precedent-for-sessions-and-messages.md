# systemd is the Precedent for a session and its messages

cmod copied Docker Engine for a session's life and Amazon SQS for its messages, and each kept its own idea of whether a session was there, so sessions ran twice, closed while open, and lost messages. cmod copies systemd for both: one record for each session, only the end of its process means ended, and the session takes its waiting messages itself. It rejects keeping both systems, because two answers to "is this session there" stay, and Temporal, because it decides by time limits. Docker stays the Precedent of cmod's commands and of its adapters for each Harness.

Jordan approved it on 2026-12-23, in #th_pia56zvvioob.
