// Illustrations of the settlement designs: financing across settlement schedules, a clearing run and vault
// capacity. Every figure is a fixed worked example, never market data.

// A liquidity provider owes 1,000,000 USDC later; the recipient wants funds today.
export const SettlementSchedule = () => {
  const [due, setDue] = useState('next')
  const [mode, setMode] = useState('fund')
  const num = (n) => n.toLocaleString('en-US')
  const when = due === 'day' ? 'this afternoon' : 'tomorrow'
  const discount = due === 'day' ? 200 : 500
  const rows = mode === 'wait'
    ? [['Recipient receives today', '0 USDC'], ['Recipient holds the claim', `1,000,000 USDC · ${when}`]]
    : [['Vault pays the recipient today', `${num(1000000 - discount)} USDC`], ['Discount', `${num(discount)} USDC`], ['Claim now held by', 'Vault'], ['Liquidity provider owes the vault', `1,000,000 USDC · ${when}`]]
  const outcome = mode === 'wait' ? ['The recipient waits.', `The liquidity provider pays 1,000,000 USDC ${when}, on its own schedule.`]
    : mode === 'fund' ? ['Paid today. Settled on schedule.', `The liquidity provider keeps its cycle and pays the vault 1,000,000 USDC ${when}.`]
    : ['Paid today. Cleared on schedule.', `Suppose the vault owes a payment firm 700,000 USDC and that firm owes the liquidity provider 700,000 USDC in the same cycle. The 700,000 offsets on all three legs, so the liquidity provider pays the vault 300,000 USDC instead of 1,000,000.`]
  return (
    <div className="tf-sim not-prose">
      <div className="tf-sim-tag">Illustrative obligation · 1,000,000 USDC</div>
      <div className="tf-sim-controls">
        <label>Liquidity provider settles
          <select value={due} onChange={(event) => setDue(event.target.value)}>
            <option value="day">Intraday</option>
            <option value="next">Tomorrow (T+1)</option>
          </select>
        </label>
        <label>Settlement
          <select value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="wait">Wait for the liquidity provider</option>
            <option value="fund">Vault buys the claim</option>
            <option value="clear">Vault buys the claim, then nets</option>
          </select>
        </label>
      </div>
      <dl className="tf-sim-result tf-sim-rows" aria-live="polite">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <p className="tf-sim-verdict" aria-live="polite"><strong>{outcome[0]}</strong> {outcome[1]}</p>
      <p className="tf-sim-note">The discount is an example, not a quoted rate. A claim is not cash: the vault carries the wait and the risk that the payer is late.</p>
    </div>
  )
}

// Three firms, three obligations in one asset and one settlement window.
export const ClearingRun = () => {
  const [model, setModel] = useState('multi')
  const [loop, setLoop] = useState(true)
  const netted = model === 'multi' && loop
  const offset = netted ? 4 : 0
  const legs = [['A owes B', 6], ['B owes C', 5], ['C owes A', 4]]
  const moved = netted ? 3 : loop ? 15 : 11
  const note = netted ? 'A 4m loop runs through all three firms. Cancel it on every leg and two payments remain. B pays C out of what it receives, so only 2m of new funding is needed.'
    : !loop ? 'C’s payment falls due later, so there is no loop to cancel. The other two obligations settle in full.'
    : model === 'bilateral' ? 'No two firms owe each other, so netting in pairs cancels nothing.'
    : 'Every obligation is paid in full.'
  return (
    <div className="tf-sim not-prose">
      <div className="tf-sim-tag">Illustrative obligations · one asset, one settlement window</div>
      <div className="tf-sim-controls">
        <div className="tf-sim-seg" role="group" aria-label="Settlement model">
          {[['gross', 'Gross'], ['bilateral', 'Bilateral'], ['multi', 'Multilateral']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={model === value} onClick={() => setModel(value)}>{label}</button>
          ))}
        </div>
        <label className="tf-sim-check"><input type="checkbox" checked={loop} onChange={() => setLoop(!loop)} /> C’s payment is due in this window</label>
      </div>
      <table>
        <thead>
          <tr><th scope="col">Obligation</th><th scope="col">Owed</th><th scope="col">To pay</th></tr>
        </thead>
        <tbody>
          {legs.map(([label, amount], i) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{amount}m</td>
              <td>{i === 2 && !loop ? 'Due later' : `${amount - offset}m`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="tf-sim-result" aria-live="polite">
        <div><dt>Obligations in this window</dt><dd>{loop ? 15 : 11}m</dd></div>
        <div><dt>Moved to settle them</dt><dd>{moved}m</dd></div>
      </dl>
      <p className="tf-sim-verdict" aria-live="polite"><strong>{netted ? '15m of obligations settle with 3m of payments.' : `${moved}m moves.`}</strong> {note}</p>
    </div>
  )
}

// One pool, two draws: capital committed to one obligation is not available to another until it returns.
export const VaultCapacity = () => {
  const [first, setFirst] = useState('active')
  const [eligible, setEligible] = useState(true)
  const available = first === 'active' ? 400000 : 1000000
  const num = (n) => n.toLocaleString('en-US')
  const outcome = !eligible ? ['Refused.', 'The asset is outside the vault’s mandate, whatever capital is free.']
    : available < 500000 ? ['Not funded in full.', 'The 500,000 request is 100,000 above what is free. It waits until the first draw repays.']
    : ['Funded.', 'The first draw repaid, so the same capital now backs the second.']
  return (
    <div className="tf-sim not-prose">
      <div className="tf-sim-tag">Illustrative vault · 1,000,000 USDC</div>
      <div className="tf-sim-controls">
        <label>First draw of 600,000
          <select value={first} onChange={(event) => setFirst(event.target.value)}>
            <option value="active">Outstanding</option>
            <option value="paid">Repaid</option>
          </select>
        </label>
        <label className="tf-sim-check"><input type="checkbox" checked={eligible} onChange={() => setEligible(!eligible)} /> Second draw is an eligible asset</label>
      </div>
      <dl className="tf-sim-result" aria-live="polite">
        <div><dt>Committed</dt><dd>{num(1000000 - available)} USDC</dd></div>
        <div><dt>Free to draw</dt><dd>{num(available)} USDC</dd></div>
        <div><dt>Second draw requested</dt><dd>500,000 USDC</dd></div>
      </dl>
      <p className="tf-sim-verdict" aria-live="polite"><strong>{outcome[0]}</strong> {outcome[1]}</p>
    </div>
  )
}
