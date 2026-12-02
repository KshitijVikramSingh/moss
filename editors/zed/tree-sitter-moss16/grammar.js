const syntax = require('./syntax.json');

module.exports = grammar({
  name: 'moss16',

  extras: () => [/[ \t\r]/],

  rules: {
    source_file: $ => seq(
      repeat(choice($._newline, seq($.line, $._newline))),
      optional($.line),
    ),

    _newline: () => /\n/,

    line: $ => choice(
      seq($.label_definition, repeat($._token), optional($.comment)),
      seq(repeat1($._token), optional($.comment)),
      $.comment,
    ),

    _token: $ => choice(
      $.identifier,
      $.directive,
      $.macro_call,
      $.hex_literal,
      $.decimal_literal,
      $.string,
      $.operator,
      '(', ')', ',',
    ),

    identifier: () => new RegExp(syntax.identifier),
    label_definition: () => token(seq(new RegExp(syntax.identifier), ':')),
    directive: () => new RegExp(`\\.${syntax.identifier}`),
    macro_call: () => new RegExp(`@${syntax.identifier}`),
    hex_literal: () => new RegExp(syntax.hexLiteral),
    decimal_literal: () => new RegExp(syntax.decimalLiteral),
    comment: () => new RegExp(syntax.comment),
    operator: () => choice(...syntax.operators),

    string: $ => prec.right(seq(
      '"',
      repeat(choice($._string_content, $.escape)),
      optional(token.immediate('"')),
    )),
    _string_content: () => token.immediate(new RegExp(syntax.stringText)),
    escape: () => token.immediate(new RegExp(syntax.escape)),
  },
});
