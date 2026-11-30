// Full-screen background behind every page: the Kanche King logo, pre-blurred
// (so there is no costly blur filter at runtime), darkened toward the bottom so
// text stays readable. Pages keep their own content on top; wrappers that used
// to paint a solid gradient are made transparent in index.css.
export default function GameBackdrop() {
  return <div className="kk-backdrop" aria-hidden="true" data-testid="game-backdrop" />;
}
