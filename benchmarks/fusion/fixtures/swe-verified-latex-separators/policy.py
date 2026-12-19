"""Build the custom separators selected for a pinned historical printer."""

def block(ordinary, numeric):
    prefix = """        mul_symbol = self._settings['mul_symbol']
        if mul_symbol in mul_symbol_table:
            separator = mul_symbol_table[mul_symbol]
            numbersep = mul_symbol_table[mul_symbol or 'dot']
        else:
            separator = mul_symbol
"""
    if ordinary == "pad":
        prefix += """            if separator and not separator[0].isspace():
                separator = ' ' + separator
            if separator and not separator[-1].isspace():
                separator += ' '
"""
    elif ordinary == "word":
        prefix += """            if re.search(r'\\\\[A-Za-z]+$', separator):
                separator += ' '
"""
    elif ordinary != "literal":
        raise ValueError(ordinary)
    prefix += "            numbersep = separator\n"
    conditions = {"same": None, "blank": "not mul_symbol.strip()",
                  "spacecmd": r"mul_symbol.strip() in ('', r'\,', r'\;', r'\:', r'\!', r'\quad', r'\qquad')",
                  "dot": "True"}
    condition = conditions[numeric]
    if condition is not None:
        prefix += "            if " + condition + ":\n                numbersep = mul_symbol_table['dot']\n"
    return prefix + """        self._settings['mul_symbol_latex'] = separator
        self._settings['mul_symbol_latex_numbers'] = numbersep

"""
