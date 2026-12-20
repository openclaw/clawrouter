"""Evaluate a bounded arithmetic expression as an exact whole number."""
import ast
import operator
import re
from fractions import Fraction

BINARY = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}
UNARY = {ast.UAdd: operator.pos, ast.USub: operator.neg}


def integer_result(expression):
    if not isinstance(expression, str) or not 1 <= len(expression) <= 240:
        return None
    text = expression.strip()
    if not re.fullmatch(r"[0-9.\s()+*/-]+", text):
        return None

    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            value = Fraction(ast.get_source_segment(text, node))
        elif isinstance(node, ast.UnaryOp) and type(node.op) in UNARY:
            value = UNARY[type(node.op)](visit(node.operand))
        elif isinstance(node, ast.BinOp) and type(node.op) in BINARY:
            value = BINARY[type(node.op)](visit(node.left), visit(node.right))
        else:
            raise ValueError("unsupported arithmetic")
        if value.numerator.bit_length() > 160 or value.denominator.bit_length() > 160:
            raise ValueError("intermediate value too large")
        return value

    try:
        tree = ast.parse(text, mode="eval")
        if len(list(ast.walk(tree))) > 100:
            return None
        result = visit(tree.body)
    except (ArithmeticError, ValueError, SyntaxError, RecursionError):
        return None
    return result.numerator if result.denominator == 1 else None
