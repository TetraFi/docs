// One parent order allocated across five illustrative liquidity sources. Prices are net USDT per USDC, in
// ten-thousandths, so every figure the reader sees is exact integer arithmetic.
export const OrderAllocation = () => {
  const [size, setSize] = useState(1000000)
  const [off, setOff] = useState([])
  const [floor, setFloor] = useState(0)

  const sources = [
    { id: 'a', name: 'Exchange A', kind: 'Order book', cap: 250000, rate: 10001 },
    { id: 'b', name: 'OTC desk B', kind: 'RFQ', cap: 350000, rate: 10000, exact: true },
    { id: 'c', name: 'Exchange C', kind: 'Order book', cap: 150000, rate: 9999 },
    { id: 'd', name: 'On-chain pool D', kind: 'AMM', cap: 150000, rate: 9998 },
    { id: 'e', name: 'Market maker E', kind: 'Stream', cap: 300000, rate: 9997 },
  ]
  const WHOLE = 9995 // desk B's quote for the whole ticket, an alternative to its 350K quote
  const on = (id) => !off.includes(id)
  const usable = (s) => on(s.id) && s.rate >= floor
  const num = (n) => Math.round(n).toLocaleString('en-US')
  const rate = (r) => (r / 10000).toFixed(4)

  // Fill the remainder from the divisible sources, best net rate first.
  const plan = (deskQty, deskRate) => {
    const parts = deskQty ? [{ id: 'b', qty: deskQty, rate: deskRate }] : []
    let left = size - deskQty
    for (const s of sources.filter((s) => !s.exact && usable(s))) {
      const qty = Math.min(left, s.cap)
      if (qty > 0) parts.push({ id: s.id, qty, rate: s.rate })
      left -= qty
    }
    return { parts, left, net: parts.reduce((sum, p) => sum + p.qty * p.rate, 0) / 10000 }
  }
  const desk = sources[1]
  const plans = [plan(0, 0)]
  if (usable(desk) && size >= desk.cap) plans.push(plan(desk.cap, desk.rate))
  if (on('b') && WHOLE >= floor) plans.push({ parts: [{ id: 'b', qty: size, rate: WHOLE }], left: 0, net: (size * WHOLE) / 10000 })
  const best = plans.sort((x, y) => x.left - y.left || y.net - x.net)[0]
  const filled = size - best.left

  const singles = sources.filter((s) => !s.exact && usable(s) && s.cap >= size).map((s) => ({ name: s.name, net: (size * s.rate) / 10000 }))
  if (on('b') && WHOLE >= floor) singles.push({ name: desk.name, net: (size * WHOLE) / 10000 })
  const single = singles.sort((x, y) => y.net - x.net)[0]
  const gain = single && !best.left ? best.net - single.net : 0

  const verdict = !filled ? 'Nothing fills at this minimum rate.'
    : best.left ? `${num(filled)} USDC fills within your limit. The remaining ${num(best.left)} expires.`
    : best.parts.length === 1 ? `${sources.find((s) => s.id === best.parts[0].id).name} fills the whole order. No split needed.`
    : gain > 0 ? `${num(gain)} USDT more than the best single source.`
    : 'No single source can fill this order. The split can.'

  return (
    <div className="tf-sim not-prose">
      <div className="tf-sim-tag">Illustrative market · Sell USDC for USDT</div>
      <div className="tf-sim-controls">
        <div className="tf-sim-seg" role="group" aria-label="Order size">
          {[100000, 500000, 1000000, 5000000].map((n) => (
            <button key={n} type="button" aria-pressed={size === n} onClick={() => setSize(n)}>{n >= 1000000 ? `${n / 1000000}M` : `${n / 1000}K`}</button>
          ))}
        </div>
        <label>Minimum rate
          <select value={floor} onChange={(event) => setFloor(Number(event.target.value))}>
            <option value={0}>None</option>
            <option value={9999}>0.9999</option>
          </select>
        </label>
      </div>
      <table>
        <thead>
          <tr><th scope="col">Source</th><th scope="col">Net rate</th><th scope="col">Allocation</th></tr>
        </thead>
        <tbody>
          {sources.map((s) => {
            const part = best.parts.find((p) => p.id === s.id)
            const share = part ? Math.round((part.qty / size) * 100) : 0
            return (
              <tr key={s.id} data-idle={part ? undefined : 'true'}>
                <th scope="row">
                  <label><input type="checkbox" checked={on(s.id)} onChange={() => setOff(on(s.id) ? [...off, s.id] : off.filter((id) => id !== s.id))} /> {s.name}</label>
                  <small>{s.kind}</small>
                </th>
                <td>{part ? rate(part.rate) : on(s.id) ? rate(s.rate) : '—'}</td>
                <td>
                  <span className="tf-sim-bar"><span style={{ width: `${share}%` }} /></span>
                  <span className="tf-sim-qty">{part ? num(part.qty) : !on(s.id) ? 'Excluded' : s.rate < floor && !part ? 'Below limit' : '0'}</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <dl className="tf-sim-result" aria-live="polite">
        <div><dt>Filled</dt><dd>{num(filled)} USDC</dd></div>
        <div><dt>Net proceeds</dt><dd>{num(best.net)} USDT</dd></div>
        <div><dt>Blended price</dt><dd>{filled ? (best.net / filled).toFixed(6) : '—'}</dd></div>
        <div><dt>Best single source</dt><dd>{single ? `${num(single.net)} USDT` : 'None can fill it'}</dd></div>
      </dl>
      <p className="tf-sim-verdict" aria-live="polite"><strong>{verdict}</strong></p>
      <p className="tf-sim-note">Rates are net of fees. Desk B quotes 350K at 1.0000 or the whole ticket at 0.9995: one or the other, never both. Unfilled quantity expires.</p>
    </div>
  )
}
