import { Frame } from "./components/layout/Frame";

// No login wall (auth-design.md decision 13): the frame always renders.
// Anonymous visitors get the public observability surface; gated controls
// render disabled and visible rather than hidden, so what exists and what's
// gated is never ambiguous. "Log in" is the last block of the frame's band, not a
// precondition for the page.
function App() {
  return <Frame />;
}

export default App;
