# Roles join as NixOS modules do

An agent holds several roles, and joining them as Ansible does lost a value with no word. Roles join as NixOS modules do: each field has a type, the type says how the roles' values join, and the agent's own line overrides them. It rejects Ansible's rule that a later role replaces an earlier one, because each role is part of what the agent is.
