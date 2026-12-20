// Classify the command forms emitted by this application, including earlier log entries.
export function operation(base, command) {
  const text = command.trim()
  switch (base) {
    case 'Neo4j': {
      // MATCH can precede a mutation. Ignore string literals and parameter values.
      const query = text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')
      return /\b(CREATE|MERGE|SET|DELETE|REMOVE|DROP)\b/i.test(query)
        ? 'Write'
        : 'Read'
    }
    case 'MongoDB':
      return /^db\.\w+\.(find|findOne|countDocuments|distinct)\(/.test(text)
        ? 'Read'
        : 'Write'
    case 'InfluxDB':
      return /^(SELECT|SHOW)\s/i.test(text) ? 'Read' : 'Write'
    case 'Redis':
      return /^(GET|TTL|ZUNION|ZRANGE|ZREVRANGE|FT\.SEARCH)\s/i.test(text)
        ? 'Read'
        : 'Write'
    default:
      throw Error('Unexpected command source')
  }
}
