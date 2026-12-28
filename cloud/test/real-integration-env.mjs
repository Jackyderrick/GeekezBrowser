export function requireIntegrationEnv(name) {
  const value = process.env[name]
  if (!value?.trim()) {
    console.error(`Missing required environment variable: ${name}`)
    process.exit(1)
  }
  return value
}
