" vimrc{{{
" Structure: bootstrap, options, statusline, appearance, autocommands,
" user commands, keymaps, plugins and plugin configuration.

" bootstrap{{{

set nocompatible " use vim defaults
set rtp^=~/.vim

" disable builtin plugins
let builtin_plugins = [
    \ '2html_plugin',
    \ 'bugreport',
    \ 'compiler',
    \ 'ftplugin',
    \ 'getscript',
    \ 'getscriptPlugin',
    \ 'gzip',
    \ 'logipat',
    \ 'man',
    \ 'matchit',
    \ 'matchparen',
    \ 'netrw',
    \ 'netrwFileHandlers',
    \ 'netrwPlugin',
    \ 'netrwSettings',
    \ 'osc52',
    \ 'optwin',
    \ 'rplugin',
    \ 'rrhelper',
    \ 'shada',
    \ 'spellfile',
    \ 'spellfile_plugin',
    \ 'synmenu',
    \ 'tar',
    \ 'tarPlugin',
    \ 'tohtml',
    \ 'tutor',
    \ 'vimball',
    \ 'vimballPlugin',
    \ 'zip',
    \ 'zipPlugin',
    \ ]

for plugin in builtin_plugins
    execute 'let g:loaded_' . plugin . '=1'
endfor

" }}}

" general{{{

" set clipboard^=unnamed,unnamedplus " system's clipboard
set timeout
set timeoutlen=300 " key mappings timeout
set noswapfile
set nobackup
set nowritebackup
set completeopt=menuone,noinsert,noselect " insert mode
set encoding=utf-8
set fileencoding=utf-8
set mouse=a " enable mouse support
set noerrorbells
set belloff=all
set backspace=indent,eol,start " backspacing in insert mode
set modelines=2
set wildmode=list:longest,list:full
set wildignore+=.git
set shortmess+=I " disable vim intro
set laststatus=2 " always show statusline
set guicursor=n-v-c:block-Cursor " using block cursor
set guicursor+=i:block-iCursor
set guicursor+=n-v-c:blinkon0
set guicursor+=i:blinkon0
" set colorcolumn=80
set ruler " show cursor position
let &fillchars = 'diff: ,eob: ,fold: ,foldopen:-,foldsep:│,foldclose:+,vert: '
" set listchars=eol:↴
" set list " show eol, ...
" set cursorline
set number " show line number
set relativenumber " (-1,+1) line number
set showmatch " highlight matching parenthesis
" set foldmethod=marker " enable folding
set signcolumn=auto
set splitright " vertical split to the right
set splitbelow " horizontal split to the bottom

let mapleader=' '
let maplocalleader='\'

" spelling
" set spelllang=en_us
" set spell

" }}}

" tabs, indent{{{

set autoindent
set cindent
" set smartindent
set smarttab
set expandtab " use spaces instead of tab
set tabstop=2 " 1 tab = 2 spaces
set softtabstop=2
set shiftwidth=2 " shifts 2 spaces when using tab
set shiftround
set linebreak " wrap on word boundary
set textwidth=0

" }}}

" searching{{{

set hlsearch " highlight search result
set incsearch " show first match when start typing
set ignorecase " ignore case sensitive when searching
set smartcase " ignore lowercase for the whole pattern

" }}}

" files, memory{{{

set hidden " enable background buffers
set viminfo='20,\"50
set history=50
set lazyredraw " faster scrolling
set synmaxcol=240 " maximum column for syntax highligh
set updatetime=100 " milli-seconds to wait for trigger an event (keymap)

" }}}

" statusline{{{

function! s:UpdateGitBranch() abort
    let l:dir = !empty(&buftype) ? getcwd() : expand('%:p:h')
    if empty(l:dir)
        let l:dir = getcwd()
    endif
    let b:git_branch = trim(system('git -C ' . shellescape(l:dir) . ' branch --show-current 2>/dev/null'))
endfunction

augroup Statusline
    autocmd!
    autocmd WinEnter,BufEnter * call s:UpdateGitBranch()
augroup END

set noshowmode " mode is shown in statusline
set statusline=
set statusline+=%1*\ [%{toupper(mode())}]\              " The current mode
set statusline+=%2*\ %<%f%m%r%h%w\                      " File path, modified, readonly, helpfile, preview
set statusline+=%=                                      " Right Side
set statusline+=%2*\ %{get(b:,'git_branch','')}         " Git branch
set statusline+=%2*\ \ %l:%v\ %3p%%                     " Line:Col number, percentage of document
" set statusline+=%2*\ %{''.(&fenc!=''?&fenc:&enc).''}  " Encoding
" set statusline+=%2*\ %{&ff}                           " FileFormat (dos/unix..)

" }}}

" colorscheme{{{

set termguicolors
filetype plugin indent on
syntax on
colorscheme 2026-dark

" }}}

" autocommands{{{

" remove trailing whitespace on save without moving the cursor
function! s:TrimTrailingWhitespace() abort
    let l:view = winsaveview()
    keeppatterns keepjumps silent! %s/\s\+$//e
    call winrestview(l:view)
endfunction

augroup UserAutocmds
    autocmd!
    autocmd BufWritePre * if &modifiable && !&binary | call s:TrimTrailingWhitespace() | endif
    " don't auto commenting new lines
    autocmd BufEnter * setlocal formatoptions-=c formatoptions-=r formatoptions-=o
augroup END

augroup TerminalWindow
    autocmd!
    " keep terminal windows clean
    autocmd TerminalWinOpen,BufWinEnter * if &buftype == 'terminal' | setlocal listchars= nonumber norelativenumber nocursorline | endif
    " restore window options when leaving a terminal buffer
    autocmd BufWinLeave * if &buftype == 'terminal' | setlocal listchars< number relativenumber | endif
    " leave insert mode when switching buffers
    autocmd BufLeave * stopinsert
augroup END

" Set filetype to helm for any yaml file inside a 'templates' folder
augroup CustomFiletypes
    autocmd!
    autocmd BufRead,BufNewFile */templates/*.yaml,*/templates/*.tpl setlocal filetype=helm
augroup END

" }}}

" user commands{{{

command! -nargs=1 SetIndent execute printf('setlocal tabstop=%s softtabstop=%s shiftwidth=%s', <args>, <args>, <args>)

function! s:QfReplace(from, to, ...) abort
    let l:flags = a:0 ? a:1 : 'g'
    execute printf('cfdo %%s/%s/%s/%s | update', a:from, a:to, l:flags)
endfunction

command! -nargs=+ QfReplace call s:QfReplace(<f-args>)

" }}}

" }}}

" keymaps{{{

" search and escape
nnoremap <silent> <A-q> q
nnoremap <silent> q <nop>
nnoremap <silent> <ESC> :nohl<CR>

" function keys
inoremap <silent> <F1> <nop>
nnoremap <silent> <F1> :set wrap!<CR>
nnoremap <silent> <F2> :%s/\<<C-r><C-w>\>//g<Left><Left>
nnoremap <silent> <F3> :set invpaste paste?<CR>

" editing
nnoremap <silent> DD "_dd
nnoremap <silent> H ^
nnoremap <silent> L $
nnoremap <silent> J <C-d>
nnoremap <silent> K <C-u>
nnoremap <silent> <C-c> ciw
" duplicate a line and comment out the first line
nnoremap <silent> yc yy<Plug>(comment-toggle-line)p

" buffers and files
nnoremap <silent> <A-v> :vsplit<CR>
nnoremap <silent> <C-t> :term<CR>
nnoremap <silent> [b :bprevious<CR>
nnoremap <silent> ]b :bnext<CR>
nnoremap <silent> \b :b#<CR>
nnoremap <silent> <C-u> <nop>
nnoremap <silent> <C-d> :bd!<CR>
nnoremap <silent> <C-q> :qa!<CR>

" tabs
nnoremap <silent> [t :tabprevious<CR>
nnoremap <silent> ]t :tabnext<CR>
nnoremap <silent> \t :tablast<CR>

" save
nnoremap <silent> <C-s> :w<CR>
inoremap <silent> <C-s> <cmd>w<CR>

" quickfix
nnoremap <silent> co :copen<CR>
nnoremap <silent> cc :cclose<CR>
nnoremap <silent> [c :cprev<CR>
nnoremap <silent> ]c :cnext<CR>
nnoremap <silent> \c :call setqflist([])<CR>

" }}}

" plugins{{{

packadd! editorconfig
packadd! comment

call plug#begin()
Plug 'junegunn/fzf.vim'
Plug 'neoclide/coc.nvim', {'branch': 'master', 'do': 'npm ci'}
Plug 'dense-analysis/ale'
call plug#end()

" }}}

" fzf{{{

let g:fzf_vim = {}
let g:fzf_vim.preview_window = ['right,80%', 'ctrl-p']
let g:fzf_layout = { 'down': '100%' }

function! s:build_quickfix_list(lines)
    call setqflist(map(copy(a:lines), '{ "filename": v:val, "lnum": 1 }'))
    copen
    cc
endfunction

let g:fzf_action = {
    \ 'ctrl-q': function('s:build_quickfix_list'),
    \ 'ctrl-t': 'tab split',
    \ 'ctrl-x': 'split',
    \ 'ctrl-v': 'vsplit' }

" overwrite fzf's commands
function! s:FzfFilesSink(lines) abort
    if empty(a:lines)
        return
    endif
    let l:key = remove(a:lines, 0)
    if l:key ==# 'ctrl-q' || (empty(l:key) && len(a:lines) > 1)
        return s:build_quickfix_list(a:lines)
    endif
    let l:cmd = get({
        \ '': 'edit',
        \ 'ctrl-t': 'tab split',
        \ 'ctrl-x': 'split',
        \ 'ctrl-v': 'vsplit',
        \ }, l:key, 'edit')
    for l:item in a:lines
        if l:cmd ==# 'edit' && fnamemodify(l:item, ':p') ==# expand('%:p')
            continue
        endif
        execute l:cmd fnameescape(l:item)
    endfor
endfunction

function! s:FzfFiles(query, bang) abort
    let l:cmd = join([
        \ 'fd',
        \ '--type f',
        \ '--color=always',
        \ '--hidden',
        \ '--follow',
        \ '--exclude .git',
        \ shellescape(a:query)
        \ ], ' ')
    let l:opts = fzf#vim#with_preview({
        \ 'options': '--multi --expect=ctrl-q,ctrl-t,ctrl-x,ctrl-v --preview "bat --color=always --style=numbers,changes {}"',
        \ 'sink*': function('s:FzfFilesSink'),
        \ })
    call fzf#run(fzf#wrap(l:cmd, l:opts, a:bang))
endfunction

function! s:FzfRg(query, bang) abort
    let l:cmd = join([
        \ 'rg',
        \ '--color=always',
        \ '--hidden',
        \ '--follow',
        \ '--no-heading',
        \ '--with-filename',
        \ '--line-number',
        \ '--column',
        \ '--smart-case',
        \ '--glob "!.git/*"',
        \ shellescape(a:query)
        \ ], ' ')
    let l:opts = fzf#vim#with_preview({
        \ 'options': '--preview "bat --color=always --style=numbers,changes {}" --delimiter : --nth 4..'
        \ })
    call fzf#vim#grep(l:cmd, l:opts, a:bang)
endfunction

command! -bang -nargs=* Files call s:FzfFiles(<q-args>, <bang>0)
command! -bang -nargs=* Rg call s:FzfRg(<q-args>, <bang>0)

nnoremap <silent> <leader>fs :GFiles?<CR>
nnoremap <silent> <leader>fc :BCommits<CR>
nnoremap <silent> <leader>ff :Files<CR>
nnoremap <silent> <leader>fg :Rg<CR>
nnoremap <silent> <leader>fb :Buffers<CR>

" }}}

" coc{{{

function! s:CocCheckBackspace() abort
    let col = col('.') - 1
    return !col || getline('.')[col - 1] =~# '\s'
endfunction

inoremap <silent><expr> <TAB>
      \ coc#pum#visible() ? coc#pum#next(1) :
      \ <SID>CocCheckBackspace() ? "\<Tab>" :
      \ coc#refresh()
inoremap <expr><S-TAB> coc#pum#visible() ? coc#pum#prev(1) : "\<C-h>"
inoremap <silent><expr> <CR> coc#pum#visible() ? coc#pum#confirm()
                              \: "\<C-g>u\<CR>\<c-r>=coc#on_enter()\<CR>"
" <c-space> to trigger completion
inoremap <silent><expr> <c-@> coc#refresh()

nmap <silent> [e <Plug>(coc-diagnostic-prev-error)
nmap <silent> ]e <Plug>(coc-diagnostic-next-error)
nmap <silent> gd <Plug>(coc-definition)
nmap <silent> gt <Plug>(coc-type-definition)
nmap <silent> gi <Plug>(coc-implementation)
nmap <silent> gr <Plug>(coc-references)
nmap <silent> gn <Plug>(coc-rename)
xmap <silent> ga <Plug>(coc-codeaction-selected)
nmap <silent> ga <Plug>(coc-codeaction-selected)

let g:coc_global_extensions = [
    \ 'coc-pairs',
    \ 'coc-json',
    \ 'coc-yaml',
    \ ]

" }}}

" ale{{{

let g:ale_sql_sqlfluff_options = '--dialect postgres'

function! PrettierFmt(buffer) abort
    return {
        \ 'command': 'prettierd %s',
        \ 'read_buffer': 1,
        \ }
endfunction

execute ale#fix#registry#Add(
    \ 'prettierfmt',
    \ 'PrettierFmt',
    \ ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'json', 'markdown'],
    \ 'format with prettierd')

" ALE's own sqlfluff fixer ignores g:ale_sql_sqlfluff_options: it hardcodes
" --dialect ansi unless a .sqlfluff config is found nearby, so Postgres
" syntax fails to parse and ALEFix silently leaves the buffer unchanged.
" Mirror it, but honour g:ale_sql_sqlfluff_options (--dialect postgres).
function! SqlfluffFmt(buffer) abort
    let l:cmd = ale#Escape(ale#Var(a:buffer, 'sql_sqlfluff_executable')) . ' fix --force'
    let l:config_file = ale#path#FindNearestFile(a:buffer, '.sqlfluff')
    if !empty(l:config_file)
        let l:cmd .= ' --config ' . ale#Escape(l:config_file)
    else
        let l:options = ale#Var(a:buffer, 'sql_sqlfluff_options')
        let l:cmd .= !empty(l:options) ? ' ' . l:options : ' --dialect ansi'
    endif
    return {
        \ 'command': l:cmd . ' %t > /dev/null',
        \ 'read_temporary_file': 1,
        \ }
endfunction

execute ale#fix#registry#Add(
    \ 'sqlflufffmt',
    \ 'SqlfluffFmt',
    \ ['sql'],
    \ 'fix SQL with sqlfluff, honouring g:ale_sql_sqlfluff_options')

let g:ale_linters_explicit = 1

let g:ale_fixers = {
    \ 'c': ['clang-format'],
    \ 'cpp': ['clang-format'],
    \ 'cuda': ['clang-format'],
    \ 'proto': ['clang-format'],
    \ 'rust': ['rustfmt'],
    \ 'go': ['gofmt'],
    \ 'python': ['ruff_format'],
    \ 'javascript': ['prettierfmt'],
    \ 'javascriptreact': ['prettierfmt'],
    \ 'typescript': ['prettierfmt'],
    \ 'typescriptreact': ['prettierfmt'],
    \ 'json': ['prettierfmt'],
    \ 'markdown': ['prettierfmt'],
    \ 'sql': ['sqlflufffmt'],
    \ }

let g:ale_floating_window_border = repeat([''], 8)
let g:ale_disable_lsp = 1
let g:ale_set_highlights = 1
let g:ale_set_signs = 1
let g:ale_sign_highlight_linenrs = 0
let g:ale_sign_error = ''
let g:ale_sign_warning = ''
let g:ale_sign_info = ''

nmap <silent> <C-i> :ALEFix<CR>

" }}}
