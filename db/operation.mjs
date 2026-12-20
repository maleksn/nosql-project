// Classify the command forms emitted by this application, including earlier log entries.
// 1. Check which database ran the command.
// 2. Look for command words and return Read or Write.
export function operation(base, command) {
  const text = command.trim()
  switch (base) {
    case 'Neo4j': {
      // MATCH can precede a mutation. Ignore string literals and parameter values.
      // Ignore words inside quotes. MATCH can also start a write query.
      const query = text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')
      return /\b(CREATE|MERGE|SET|DELETE|REMOVE|DROP)\b/i.test(query)
        ? 'Write'
        : 'Read'
    }
    case 'MongoDB':
      // Check the MongoDB method name for a read.
      return /^db\.\w+\.(find|findOne|countDocuments|distinct)\(/.test(text)
        ? 'Read'
        : 'Write'
    case 'InfluxDB':
      // SELECT reads values. SHOW reads information about the database.
      return /^(SELECT|SHOW)\s/i.test(text) ? 'Read' : 'Write'
    case 'Redis':
      // These Redis commands read data without changing the saved values.
      return /^(GET|TTL|ZUNION|ZRANGE|ZREVRANGE|FT\.SEARCH)\s/i.test(text)
        ? 'Read'
        : 'Write'
    default:
      throw Error('Unexpected command source')
  }
}
