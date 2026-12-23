"""Numbers typed as text in an import file, in the notations found in Tunisian and foreign spreadsheets."""
import pytest

from routes.import_donnees import _num


@pytest.mark.parametrize("text,value", [
    ("1.234,5", 1234.5), ("1.234,500", 1234.5), ("1.234.567,5", 1234567.5),     # dot for thousands, comma decimals
    ("1,234.5", 1234.5), ("1,234,567.5", 1234567.5),                            # the reverse
    ("1.234.567", 1234567), ("1,234,567", 1234567),
    ("1 234,5", 1234.5), ("1\u202f234,500 TND", 1234.5), ("-1.234,5", -1234.5),
    ("4,850", 4.85), ("1.234", 1.234), ("12500.75", 12500.75), ("250", 250), (12.5, 12.5),   # one sign: decimals, as before
])
def test_reads(text, value):
    assert _num(text) == pytest.approx(value)


@pytest.mark.parametrize("text", ["12,34.5", "1.23,4,5", "1,2,3", "1.2345,6", "abc"])
def test_refuses_what_is_not_clear(text):
    with pytest.raises(ValueError, match="n'est pas un nombre"):
        _num(text)


def test_empty_is_none():
    assert _num(" ") is None and _num(None) is None
