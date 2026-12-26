# A session of another computer reads no folder of this one

A session's list shows its roles, which come from agent files. For a session whose record names another computer, `cmod serve` reads the agent files of the home folder, which every computer of the person shares, and never the folder the session ran in. It rejects reading that path here, because a path belongs to one computer: here it can hold another project's files, or make macOS mount a folder while every other call waits.
