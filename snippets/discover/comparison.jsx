export const Comparison = ({ alternatives, groups, children }) => {
  const [selected, setSelected] = useState(0)
  const products = ['TetraFi', ...alternatives]

  return (
    <div className="buyer-matrix">
      <label className="buyer-picker">
        Compare TetraFi with
        <select aria-label="Compare TetraFi with" value={selected} onChange={event => setSelected(Number(event.target.value))}>
          {alternatives.map((name, index) => <option key={name} value={index}>{name}</option>)}
        </select>
      </label>
      <div className="not-prose buyer-grid">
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
            <tbody>
              {rows.map(([label, ...answers]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {answers.map((answer, index) => (
                    <td key={products[index]} data-compare={index === selected + 1 ? 'selected' : undefined}>{answer}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <details>
        <summary>Product sources and scope</summary>
        {children}
      </details>
    </div>
  )
}
