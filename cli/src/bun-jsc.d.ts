import 'bun:jsc'

declare module 'bun:jsc' {
  function samplingProfilerStackTraces(): SamplingProfileStackTraces
}
