export const Comparison = ({ alternatives, groups, children }) => {
  const [selected, setSelected] = useState(0)
  const [expanded, setExpanded] = useState(null)
  const products = ['TetraFi', ...alternatives]
  const marks = { yes: '✓', partial: '◐', unknown: '—' }
  const meanings = { yes: 'Supported', partial: 'Partial, or on some platforms', unknown: 'Not or rarely documented' }

  return (
    <div className="buyer-matrix">
      {alternatives.length > 1 && (
        <label className="buyer-picker">
          Compare TetraFi with
          <select aria-label="Compare TetraFi with" value={selected} onChange={event => setSelected(Number(event.target.value))}>
            {alternatives.map((name, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </label>
      )}
      <div className="not-prose buyer-grid">
        <div className="buyer-key">
          {['yes', 'partial', 'unknown'].map(status => (
            <span key={status}><b aria-hidden="true">{marks[status]}</b> {meanings[status]}</span>
          ))}
        </div>
        {groups.map(([title, ...rows]) => (
          <table key={title} aria-label={title}>
            <thead>
              <tr>
                <th scope="col">{title}</th>
                {products.map((name, index) => (
                  <th key={name} scope="col" data-compare={index === selected + 1 ? 'selected' : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            {rows.map(([label, ...answers]) => (
              <tbody key={label}>
                <tr>
                  <th scope="row">
                    <button type="button" aria-expanded={expanded === label} onClick={() => setExpanded(expanded === label ? null : label)}>
                      <span aria-hidden="true">{expanded === label ? '−' : '+'}</span>{label}
                    </button>
                  </th>
                  {answers.map(([status], index) => (
                    <td key={products[index]} data-compare={index === selected + 1 ? 'selected' : undefined}>
                      <span className="buyer-mark" data-status={status} role="img" aria-label={meanings[status]}>{marks[status]}</span>
                    </td>
                  ))}
                </tr>
                {expanded === label && (
                  <tr className="buyer-notes">
                    <td colSpan={products.length + 1}>
                      {answers.map(([, note], index) => (
                        <div key={products[index]} data-compare={index === selected + 1 ? 'selected' : undefined}>
                          <strong>{products[index]}:</strong> {note}
                        </div>
                      ))}
                    </td>
                  </tr>
                )}
              </tbody>
            ))}
          </table>
        ))}
      </div>
      <details>
        <summary>Sources and scope</summary>
        {children}
      </details>
    </div>
  )
}
