"""HR rules from the user test: IRPP on one-off bonuses, typable operator logins."""
from decimal import Decimal as Dec

from fiscal import calcul_irpp_mensuel
from routes.operateurs import latin_username


def _cnss(brut):
    return (Dec(brut) * Dec("9.18") / 100).quantize(Dec("0.001"))


def test_bonus_is_not_annualised():
    # base 2 500, head of family, 2 children, 13th month 2 500 in December
    k = calcul_irpp_mensuel(Dec(5000), _cnss(5000), True, 2, {}, exceptionnel_mois=Dec(2500))
    assert k["irpp"] == Dec("1070.633")
    regular = calcul_irpp_mensuel(Dec(2500), _cnss(2500), True, 2, {})
    assert regular["irpp"] == Dec("389.483")


def test_no_bonus_unchanged():
    a = calcul_irpp_mensuel(Dec(1800), _cnss(1800), False, 0, {})
    b = calcul_irpp_mensuel(Dec(1800), _cnss(1800), False, 0, {}, exceptionnel_mois=Dec(0))
    assert a == b


def test_latin_username():
    assert latin_username("هشام", "بن عمار") == "hbnamar"
    assert latin_username("Éric", "Ben Salah") == "ebensalah"
    assert latin_username("Ali", "") == "a"
