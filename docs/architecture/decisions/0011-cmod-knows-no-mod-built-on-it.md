# cmod knows no mod that is built on it

A mod that connects cmod to a Harness, or draws its screens, is built on cmod, and could come to depend on what cmod does for it by name. Such a mod depends on cmod, and cmod treats it as any other mod, so `cmod update cmod` updates cmod alone and a release that needs a newer mod waits until that mod is out. It rejects a list of special mods in cmod, because each one would make cmod change whenever that mod does.
