// Steps that happen in this order, drawn as a route: a plum line with
// numbered stops (home "How it works", /how-it-works, /employers). Only for a
// real sequence; anything else is a plain list or paragraphs.
export default function RouteSteps({ steps, className = '' }) {
  return (
    <ol className={'route-steps' + (className ? ' ' + className : '')}>
      {steps.map((step, i) => (
        <li key={i} className="route-step">
          <span className="route-stop" aria-hidden="true">{i + 1}</span>
          <div className="route-text">{step}</div>
        </li>
      ))}
    </ol>
  );
}
