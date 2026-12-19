"""House rule for the legacy admin UI charts (Chart.js): every chart explains how to read it, and every
chart with axes names them. The same rule is enforced for the new interface by
frontend-v2/src/lib/chartAxes.test.ts."""
import re
from pathlib import Path

JS = Path(__file__).resolve().parents[2] / "frontend" / "admin" / "js"


def _charts(src: str):
    """Yield the text of each `new Chart(` call, up to the next one (or end of file)."""
    starts = [m.start() for m in re.finditer(r"new Chart\(", src)]
    for i, s in enumerate(starts):
        yield src[s:(starts[i + 1] if i + 1 < len(starts) else len(src))][:6000]


def test_every_legacy_chart_has_a_reading_note_and_named_axes():
    seen, problems = 0, []
    for f in sorted(JS.glob("*.js")):
        for body in _charts(f.read_text(encoding="utf-8")):
            seen += 1
            if "chartNote(" not in body:
                problems.append(f"{f.name}: chart without a reading note (plugins.subtitle: chartNote(...))")
            if "doughnut" not in body[:400] and "chartAxis(" not in body:
                problems.append(f"{f.name}: chart with axes but no axis title (title: chartAxis(...))")
    assert seen >= 11
    assert not problems, "\n".join(problems)
