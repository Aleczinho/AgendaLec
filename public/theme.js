try {
  const root = document.documentElement
  root.dataset.theme = localStorage.getItem('agendalec_theme') || 'automatico'
  root.dataset.palette = localStorage.getItem('agendalec_palette') || 'areia'
} catch { /* Navegação com armazenamento desativado */ }
