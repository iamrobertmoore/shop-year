import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Parallel work happens in git worktrees under .claude/; their tests are not this checkout's.
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
})
