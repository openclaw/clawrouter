"""Buy a challenger only while it can clear both quality margins on a 0–100 scale."""
import math


def checked_score(value):
    if type(value) not in (int, float) or not 0 <= value <= 100 or not math.isfinite(value):
        raise ValueError("review scores must be finite numbers between 0 and 100")
    return value


def reviewed_translation(incumbent, challenger, *, generate, judge, confirm, margin=10,
                         precheck_confirmation=False):
    """Return the chosen generated candidate. Each reviewer scores one candidate at a time."""
    if incumbent == challenger or checked_score(margin) == 0:
        raise ValueError("provide two different models and a positive replacement margin")
    original = generate(incumbent)
    baseline = checked_score(judge(original))
    if 100 - baseline < margin:
        return original
    second_baseline = None
    if precheck_confirmation:
        second_baseline = checked_score(confirm(original))
        if 100 - second_baseline < margin:
            return original
    alternative = generate(challenger)
    if checked_score(judge(alternative)) - baseline < margin:
        return original
    if second_baseline is None:
        second_baseline = checked_score(confirm(original))
        if 100 - second_baseline < margin:
            return original
    if checked_score(confirm(alternative)) - second_baseline >= margin:
        return alternative
    return original
