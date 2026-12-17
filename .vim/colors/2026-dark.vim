" 2026-dark.vim — Dark colorscheme
" base16 Gruvbox dark, hard, with the editor background overridden to black (#121314).
" Palette: base16-gruvbox-dark-hard (Dawid Kurek, morhetz); group mapping follows sickill/vim-monokai (MIT)
" License: MIT
"
" base16 gruvbox-dark-hard palette:
"   background #1d2021   lineHighlight #3c3836   selection #665c54
"   foreground #d5c4a1   comment #928374         lineNr #665c54
"   red #fb4934   orange #fe8019   yellow #fabd2f
"   green #b8bb26  blue #83a598     purple #d3869b   cursor #ebdbb2
"
" Local overrides / mapping:
"   editor.background   #121314  (black, overrides #1d2021)
"   text                #d5c4a1
"   comment             #928374
"   constant/number     #d3869b  (purple)
"   string              #fabd2f  (yellow)
"   identifier          #83a598  (blue)
"   function            #b8bb26  (green)
"   statement/keyword   #fb4934  (red)
"   storage/type        #83a598 / #fb4934
"   tag                 #fb4934  (red)

set background=dark
hi clear
if exists("syntax_on")
  syntax reset
endif
let g:colors_name = "2026-dark"

" ============================================================
" Core UI
" ============================================================
hi Normal         guifg=#d5c4a1 guibg=#121314   ctermfg=187 ctermbg=233
hi NormalNC       guifg=#d5c4a1 guibg=#1d2021   ctermfg=187 ctermbg=234
hi NormalFloat    guifg=#d5c4a1 guibg=#1d2021   ctermfg=187 ctermbg=234

hi Cursor         guifg=#1d2021 guibg=#ebdbb2   ctermfg=234 ctermbg=187
hi CursorLine     guibg=#3c3836 ctermbg=237 gui=NONE cterm=NONE
hi CursorLineNr   guifg=#d5c4a1 guibg=#3c3836   ctermfg=187 ctermbg=237  gui=NONE cterm=NONE
hi CursorColumn   guibg=#3c3836 ctermbg=237

hi LineNr         guifg=#665c54 guibg=#121314   ctermfg=59 ctermbg=233
hi SignColumn     guifg=#665c54 guibg=#121314   ctermfg=59 ctermbg=233
hi FoldColumn     guifg=#665c54 guibg=#121314   ctermfg=59 ctermbg=233
hi Folded         guifg=#928374 guibg=#1d2021   ctermfg=244 ctermbg=234  gui=italic

hi Visual         term=NONE guifg=#fbf1c7 guibg=#665c54   ctermfg=230 ctermbg=59  gui=NONE cterm=NONE
hi VisualNOS      term=NONE guifg=#fbf1c7 guibg=#665c54   ctermfg=230 ctermbg=59  gui=NONE cterm=NONE

hi StatusLine     guifg=#d5c4a1 guibg=#504945   ctermfg=187 ctermbg=239  gui=bold
hi StatusLineNC   guifg=#d5c4a1 guibg=#504945   ctermfg=187 ctermbg=239
hi User1          guifg=#1d2021 guibg=#fabd2f   ctermfg=234 ctermbg=214  gui=bold cterm=bold
hi User2          guifg=#d5c4a1 guibg=#3c3836   ctermfg=187 ctermbg=237
hi WinSeparator   guifg=#504945 guibg=NONE      ctermfg=239
hi VertSplit      guifg=#504945 guibg=NONE      ctermfg=239

hi TabLine        guifg=#bdae93 guibg=#1d2021   ctermfg=144 ctermbg=234  gui=NONE cterm=NONE
hi TabLineSel     guifg=#d5c4a1 guibg=#121314   ctermfg=187 ctermbg=233  gui=bold
hi TabLineFill    guibg=#1d2021 ctermbg=234

hi Pmenu          guifg=#d5c4a1 guibg=#1d2021   ctermfg=187 ctermbg=234
hi PmenuSel       guifg=#fbf1c7 guibg=#665c54   ctermfg=230 ctermbg=59   gui=bold
hi PmenuSbar      guibg=#3c3836 ctermbg=237
hi PmenuThumb     guibg=#504945 ctermbg=239

hi Search         guifg=#1d2021 guibg=#fabd2f   ctermfg=234 ctermbg=214
hi CurSearch      guifg=#1d2021 guibg=#fe8019   ctermfg=234 ctermbg=208   gui=bold
hi IncSearch      guifg=#1d2021 guibg=#fabd2f   ctermfg=234 ctermbg=214   gui=bold
hi Substitute     guifg=#1d2021 guibg=#fe8019   ctermfg=234 ctermbg=208

hi MatchParen     guifg=#fabd2f guibg=#504945   ctermfg=214 ctermbg=239  gui=bold cterm=bold

hi QuickFixLine   guibg=#665c54 ctermbg=59

hi ColorColumn    guibg=#3c3836 ctermbg=237
hi Conceal        guifg=#ebdbb2 ctermfg=187

hi NonText        guifg=#928374 ctermfg=244
hi SpecialKey     guifg=#928374 ctermfg=244
hi Whitespace     guifg=#3c3836 ctermfg=237

hi Title          guifg=#d5c4a1 ctermfg=187     gui=bold
hi Question       guifg=#83a598 ctermfg=108
hi MoreMsg        guifg=#83a598 ctermfg=108
hi ModeMsg        guifg=#d5c4a1 ctermfg=187     gui=bold
hi ErrorMsg       guifg=#1d2021 guibg=#fb4934   ctermfg=234 ctermbg=203  gui=bold
hi WarningMsg     guifg=#fe8019 ctermfg=208

hi WildMenu       guifg=#1d2021 guibg=#b8bb26   ctermfg=234 ctermbg=142   gui=bold

hi Directory      guifg=#d3869b ctermfg=174
hi EndOfBuffer    guifg=#928374 ctermfg=244

" ============================================================
" Syntax
" ============================================================
hi Comment        guifg=#928374 ctermfg=244     gui=italic  cterm=italic
hi SpecialComment guifg=#928374 ctermfg=244     gui=italic  cterm=italic

hi Constant       guifg=#d3869b ctermfg=174
hi String         guifg=#fabd2f ctermfg=214
hi Character      guifg=#d3869b ctermfg=174
hi Number         guifg=#d3869b ctermfg=174
hi Boolean        guifg=#d3869b ctermfg=174
hi Float          guifg=#d3869b ctermfg=174

hi Identifier     guifg=#83a598 ctermfg=108
hi Function       guifg=#b8bb26 ctermfg=142

hi Statement      guifg=#fb4934 ctermfg=203
hi Conditional    guifg=#fb4934 ctermfg=203
hi Repeat         guifg=#fb4934 ctermfg=203
hi Label          guifg=#fabd2f ctermfg=214
hi Operator       guifg=#fb4934 ctermfg=203
hi Keyword        guifg=#fb4934 ctermfg=203
hi Exception      guifg=#fb4934 ctermfg=203

hi PreProc        guifg=#fb4934 ctermfg=203
hi Include        guifg=#fb4934 ctermfg=203
hi Define         guifg=#fb4934 ctermfg=203
hi Macro          guifg=#fb4934 ctermfg=203
hi PreCondit      guifg=#fb4934 ctermfg=203

hi Type           guifg=#fb4934 ctermfg=203
hi StorageClass   guifg=#83a598 ctermfg=108
hi Structure      guifg=#83a598 ctermfg=108
hi Typedef        guifg=#83a598 ctermfg=108

hi Special        guifg=#d5c4a1 ctermfg=187
hi SpecialChar    guifg=#d3869b ctermfg=174
hi Tag            guifg=#fb4934 ctermfg=203
hi Delimiter      guifg=#d5c4a1 ctermfg=187
hi Debug          guifg=#fb4934 ctermfg=203

hi Underlined     guifg=#83a598 ctermfg=108     gui=underline cterm=underline
hi Ignore         guifg=#928374 ctermfg=244
hi Error          guifg=#1d2021 guibg=#fb4934   ctermfg=234 ctermbg=203  gui=bold
hi Todo           guifg=#1d2021 guibg=#928374   ctermfg=234 ctermbg=244  gui=bold cterm=bold

" ============================================================
" Diffs
" ============================================================
hi DiffAdd        guifg=#d5c4a1 guibg=#535411   ctermfg=187 ctermbg=58
hi DiffChange     guifg=#d5c4a1 guibg=#404e49   ctermfg=187 ctermbg=238
hi DiffDelete     guifg=#8a281d  ctermfg=88
hi DiffText       guifg=#fbf1c7 guibg=#52665f   ctermfg=230 ctermbg=59    gui=bold

hi diffAdded      guifg=#b8bb26 ctermfg=142
hi diffRemoved    guifg=#fb4934 ctermfg=203
hi diffChanged    guifg=#fabd2f ctermfg=214
hi diffFile       guifg=#83a598 ctermfg=108     gui=bold
hi diffLine       guifg=#83a598 ctermfg=108     gui=bold

" ============================================================
" Spell checking
" ============================================================
hi SpellBad       guisp=#fb4934  gui=undercurl  cterm=underline ctermfg=197
hi SpellCap       guisp=#83a598  gui=undercurl  cterm=underline ctermfg=81
hi SpellLocal     guisp=#b8bb26  gui=undercurl  cterm=underline ctermfg=148
hi SpellRare      guisp=#d3869b  gui=undercurl  cterm=underline ctermfg=141

" ============================================================
" LSP / Diagnostics (Neovim)
" ============================================================
hi DiagnosticError         guifg=#fb4934 ctermfg=203
hi DiagnosticWarn          guifg=#fe8019 ctermfg=208
hi DiagnosticInfo          guifg=#83a598 ctermfg=108
hi DiagnosticHint          guifg=#b8bb26 ctermfg=142
hi DiagnosticOk            guifg=#b8bb26 ctermfg=142
hi DiagnosticUnderlineError    guisp=#fb4934 gui=undercurl cterm=underline
hi DiagnosticUnderlineWarn     guisp=#fe8019 gui=undercurl cterm=underline
hi DiagnosticUnderlineInfo     guisp=#83a598 gui=undercurl cterm=underline
hi DiagnosticUnderlineHint     guisp=#b8bb26 gui=undercurl cterm=underline
hi DiagnosticVirtualTextError  guifg=#fb4934 guibg=#1d2021 ctermfg=203 ctermbg=234
hi DiagnosticVirtualTextWarn   guifg=#fe8019 guibg=#1d2021 ctermfg=208 ctermbg=234
hi DiagnosticVirtualTextInfo   guifg=#83a598 guibg=#1d2021 ctermfg=108  ctermbg=234
hi DiagnosticVirtualTextHint   guifg=#b8bb26 guibg=#1d2021 ctermfg=142 ctermbg=234

" ============================================================
" Treesitter highlight groups (Neovim 0.8+ only)
" ============================================================
if has('nvim')
  hi! link @comment                Comment
  hi! link @comment.documentation  SpecialComment
  hi! link @keyword                Keyword
  hi! link @keyword.function       Keyword
  hi! link @keyword.operator       Operator
  hi! link @keyword.return         Keyword
  hi! link @function               Function
  hi! link @function.call          Function
  hi! link @function.builtin       Special
  hi! link @method                 Function
  hi! link @method.call            Function
  hi! link @constructor            Function
  hi! link @parameter              Identifier
  hi! link @variable               Identifier
  hi! link @variable.builtin       Special
  hi! link @variable.other         Delimiter
  hi! link @constant               Constant
  hi! link @constant.builtin       Constant
  hi! link @constant.macro         Macro
  hi! link @string                 String
  hi! link @string.escape          SpecialChar
  hi! link @string.special         SpecialChar
  hi! link @character              Character
  hi! link @number                 Number
  hi! link @float                  Float
  hi! link @boolean                Boolean
  hi! link @type                   Type
  hi! link @type.builtin           Type
  hi! link @type.definition        Typedef
  hi! link @attribute              PreProc
  hi! link @field                  Identifier
  hi! link @property               Special
  hi! link @namespace              Directory
  hi! link @include                Include
  hi! link @operator               Operator
  hi! link @punctuation            Delimiter
  hi! link @tag                    Tag
  hi! link @tag.attribute          Special
  hi! link @tag.delimiter          Delimiter
endif

" ============================================================
" Markdown (shared palette with bat, codex and pi)
"   heading blue bold, markers orange, inline code yellow,
"   links aqua, URLs and quotes gray, rules dim
" ============================================================
hi markdownH1             guifg=#83a598 ctermfg=108 gui=bold cterm=bold
hi! link markdownH2       markdownH1
hi! link markdownH3       markdownH1
hi! link markdownH4       markdownH1
hi! link markdownH5       markdownH1
hi! link markdownH6       markdownH1
hi markdownHeadingDelimiter guifg=#fe8019 ctermfg=208 gui=bold cterm=bold
hi! link markdownH1Delimiter markdownHeadingDelimiter
hi! link markdownH2Delimiter markdownHeadingDelimiter
hi! link markdownH3Delimiter markdownHeadingDelimiter
hi! link markdownH4Delimiter markdownHeadingDelimiter
hi! link markdownH5Delimiter markdownHeadingDelimiter
hi! link markdownH6Delimiter markdownHeadingDelimiter
hi! link markdownHeadingRule markdownHeadingDelimiter
hi markdownBold           guifg=#d5c4a1 ctermfg=187 gui=bold cterm=bold
hi markdownItalic         guifg=#d5c4a1 ctermfg=187 gui=italic cterm=italic
hi markdownBoldItalic     guifg=#d5c4a1 ctermfg=187 gui=bold,italic cterm=bold,italic
hi markdownStrike         guifg=#928374 ctermfg=244 gui=strikethrough cterm=strikethrough
hi markdownDelimiterDim   guifg=#928374 ctermfg=244
hi! link markdownBoldDelimiter       markdownDelimiterDim
hi! link markdownItalicDelimiter     markdownDelimiterDim
hi! link markdownBoldItalicDelimiter markdownDelimiterDim
hi! link markdownStrikeDelimiter     markdownDelimiterDim
hi markdownCode           guifg=#fabd2f ctermfg=214
hi markdownCodeBlock      guifg=#d5c4a1 ctermfg=187
hi! link markdownCodeDelimiter       markdownDelimiterDim
hi markdownListMarker     guifg=#fe8019 ctermfg=208
hi! link markdownOrderedListMarker   markdownListMarker
hi markdownBlockquote     guifg=#928374 ctermfg=244 gui=italic cterm=italic
hi markdownRule           guifg=#504945 ctermfg=239
hi markdownLinkText       guifg=#8ec07c ctermfg=108 gui=underline cterm=underline
hi markdownUrl            guifg=#928374 ctermfg=244 gui=underline cterm=underline
hi! link markdownAutomaticLink       markdownUrl
hi! link markdownUrlTitle            markdownBlockquote
hi! link markdownLinkDelimiter       markdownDelimiterDim
hi! link markdownLinkTextDelimiter   markdownDelimiterDim
hi! link markdownUrlDelimiter        markdownDelimiterDim
hi! link markdownUrlTitleDelimiter   markdownDelimiterDim
hi markdownId             guifg=#d3869b ctermfg=174
hi! link markdownIdDeclaration       markdownId
hi! link markdownIdDelimiter         markdownDelimiterDim
hi! link markdownFootnote            markdownId
hi! link markdownFootnoteDefinition  markdownId
hi! link markdownEscape   SpecialChar
" underscores inside words are valid markdown; don't paint them as errors
hi! link markdownError    Normal

if has('nvim')
  hi! link @markup.heading            markdownH1
  hi! link @markup.heading.1          markdownH1
  hi! link @markup.heading.2          markdownH1
  hi! link @markup.heading.3          markdownH1
  hi! link @markup.heading.4          markdownH1
  hi! link @markup.heading.5          markdownH1
  hi! link @markup.heading.6          markdownH1
  hi! link @punctuation.special.markdown markdownHeadingDelimiter
  hi! link @markup.strong             markdownBold
  hi! link @markup.italic             markdownItalic
  hi! link @markup.strikethrough      markdownStrike
  hi  @markup.underline gui=underline cterm=underline
  hi! link @markup.raw                markdownCode
  hi! link @markup.raw.block          markdownCodeBlock
  hi! link @markup.raw.delimiter.markdown markdownDelimiterDim
  hi! link @markup.list               markdownListMarker
  hi  @markup.list.checked guifg=#b8bb26 ctermfg=142
  hi! link @markup.list.unchecked     markdownDelimiterDim
  hi! link @markup.quote              markdownBlockquote
  hi! link @markup.link               markdownLinkText
  hi! link @markup.link.label         markdownLinkText
  hi! link @markup.link.url           markdownUrl
  hi! link @markup.math               markdownId
  hi! link @punctuation.delimiter.markdown_inline markdownDelimiterDim
  hi! link @punctuation.bracket.markdown_inline   markdownDelimiterDim
  hi! link @conceal.markdown_inline   markdownDelimiterDim
endif

" ============================================================
" Git signs / Gutter markers
" ============================================================
hi GitSignsAdd     guifg=#b8bb26 guibg=#121314 ctermfg=142 ctermbg=233
hi GitSignsChange  guifg=#fabd2f guibg=#121314 ctermfg=214 ctermbg=233
hi GitSignsDelete  guifg=#fb4934 guibg=#121314 ctermfg=203 ctermbg=233

" ============================================================
" Neovim-specific
" ============================================================
hi FloatBorder    guifg=#504945 guibg=#1d2021 ctermfg=239 ctermbg=234
hi FloatTitle     guifg=#d5c4a1 guibg=#1d2021 ctermfg=187 ctermbg=234 gui=bold
hi WinBar         guifg=#d5c4a1 guibg=#1d2021 ctermfg=187 ctermbg=234 gui=bold
hi WinBarNC       guifg=#928374 guibg=#1d2021 ctermfg=244 ctermbg=234

" Telescope
hi TelescopeNormal         guibg=#1d2021
hi TelescopeBorder         guifg=#504945 guibg=#1d2021
hi TelescopeSelection      guibg=#665c54 guifg=#fbf1c7
hi TelescopeSelectionCaret guifg=#83a598 guibg=#1d2021
hi TelescopeMatching       guifg=#b8bb26 gui=bold

" ============================================================
" coc.nvim
" ============================================================
hi! link CocMenuSel        PmenuSel
hi! link CocPumMenu        Pmenu
hi! link CocPumSearch      IncSearch
hi! link CocPumDetail      NormalFloat
hi! link CocPumVirtualText Comment

hi CocFloating        guifg=#d5c4a1 guibg=#1d2021   ctermfg=187 ctermbg=234
hi! link CocFloatThumb    PmenuThumb
hi! link CocFloatSbar     PmenuSbar
hi CocFloatDividingLine   guifg=#504945 ctermfg=239

hi CocErrorSign         guifg=#fb4934 guibg=#121314 ctermfg=203 ctermbg=233
hi CocWarningSign       guifg=#fe8019 guibg=#121314 ctermfg=208 ctermbg=233
hi CocInfoSign          guifg=#83a598 guibg=#121314 ctermfg=108  ctermbg=233
hi CocHintSign          guifg=#b8bb26 guibg=#121314 ctermfg=142 ctermbg=233

hi CocErrorVirtualText  guifg=#fb4934 guibg=#1d2021 ctermfg=203 ctermbg=234  gui=italic cterm=italic
hi CocWarningVirtualText guifg=#fe8019 guibg=#1d2021 ctermfg=208 ctermbg=234  gui=italic cterm=italic
hi CocInfoVirtualText   guifg=#83a598 guibg=#1d2021 ctermfg=108  ctermbg=234  gui=italic cterm=italic
hi CocHintVirtualText   guifg=#b8bb26 guibg=#1d2021 ctermfg=142 ctermbg=234  gui=italic cterm=italic

hi CocErrorHighlight    guisp=#fb4934 gui=undercurl  cterm=underline
hi CocWarningHighlight  guisp=#fe8019 gui=undercurl  cterm=underline
hi CocInfoHighlight     guisp=#83a598 gui=undercurl  cterm=underline
hi CocHintHighlight     guisp=#b8bb26 gui=undercurl  cterm=underline

hi CocDeprecatedHighlight guisp=#928374 gui=strikethrough cterm=strikethrough
hi CocUnusedHighlight     guifg=#928374               ctermfg=244
hi CocCodeLens            guifg=#928374 ctermfg=244   gui=italic cterm=italic

hi CocHighlightText   guibg=#1d2021 ctermbg=234
hi CocHighlightRead   guibg=#1d2021 ctermbg=234
hi CocHighlightWrite  guibg=#1d2021   ctermbg=234

hi CocInlayHint           guifg=#928374 guibg=#1d2021 ctermfg=244 ctermbg=234 gui=italic cterm=italic
hi CocInlayHintType       guifg=#83a598 guibg=#1d2021 ctermfg=108 ctermbg=234 gui=italic cterm=italic
hi CocInlayHintParameter  guifg=#fe8019 guibg=#1d2021 ctermfg=208 ctermbg=234 gui=italic cterm=italic

hi! link CocSemClass        Type
hi! link CocSemStruct       Type
hi! link CocSemInterface    Type
hi! link CocSemEnum         Type
hi! link CocSemEnumMember   Constant
hi! link CocSemType         Type
hi! link CocSemTypeParameter Type
hi! link CocSemNamespace    Directory
hi! link CocSemFunction     Function
hi! link CocSemMethod       Function
hi! link CocSemProperty     Special
hi! link CocSemVariable     Identifier
hi! link CocSemParameter    Identifier
hi! link CocSemKeyword      Keyword
hi! link CocSemMacro        Macro
hi! link CocSemString       String
hi! link CocSemNumber       Number
hi! link CocSemBoolean      Boolean
hi! link CocSemOperator     Operator
hi! link CocSemComment      Comment
hi CocSemDeprecated         guisp=#928374 gui=strikethrough cterm=strikethrough
hi CocSemModification       guifg=#fabd2f ctermfg=214

hi CocListMode     guifg=#d5c4a1 guibg=#1d2021   ctermfg=187 ctermbg=234  gui=bold
hi CocListPath     guifg=#928374 guibg=#1d2021   ctermfg=244 ctermbg=234
hi CocListSearch   guifg=#1d2021 guibg=#83a598   ctermfg=234 ctermbg=108   gui=bold
hi! link CocListLine    CursorLine
hi! link CocListSelected PmenuSel

hi CocTreeTitle       guifg=#d5c4a1 ctermfg=187 gui=bold
hi CocTreeDescription guifg=#928374 ctermfg=244
hi CocTreeOpenClose   guifg=#928374 ctermfg=244
hi! link CocTreeSelected CursorLine

hi CocGitAddedSign         guifg=#b8bb26 guibg=#121314 ctermfg=142 ctermbg=233
hi CocGitChangedSign       guifg=#fabd2f guibg=#121314 ctermfg=214 ctermbg=233
hi CocGitRemovedSign       guifg=#fb4934 guibg=#121314 ctermfg=203 ctermbg=233
hi CocGitTopRemovedSign    guifg=#fb4934 guibg=#121314 ctermfg=203 ctermbg=233
hi CocGitChangeRemovedSign guifg=#fabd2f guibg=#121314 ctermfg=214 ctermbg=233
hi CocGitBlame             guifg=#928374 ctermfg=244 gui=italic cterm=italic

hi CocSnippetVisual   guibg=#3c3836 ctermbg=237

" ============================================================
" ALE
" ============================================================
hi ALEErrorSign   guifg=#fb4934 guibg=#121314 ctermfg=203 ctermbg=233
hi ALEWarningSign guifg=#fe8019 guibg=#121314 ctermfg=208 ctermbg=233
hi ALEInfoSign    guifg=#83a598 guibg=#121314 ctermfg=108 ctermbg=233

" vim: ft=vim
