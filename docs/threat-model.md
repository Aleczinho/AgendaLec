# Ameaças e controles

Fronteiras de confiança entre navegador, entrada HTTPS, API, SQL, SMTP e repositório de cópias. Ativos incluem agenda, notas, localização, credenciais, sessões e autoridade administrativa. Estimativas qualitativas para orientar revisão.

|STRIDE e cenário|Impacto / probabilidade|Controle no código|Pendência e risco residual|
|---|---|---|---|
|S · roubo de senha|alto / média|bcrypt, TOTP, revogação, limites|monitorar abuso entre réplicas e recuperação de MFA|
|T · troca de UUID de recurso|alto / média|filtro de dono, RLS transacional e FKs|ampliar cobertura de perfis, solicitações e joins|
|R · mudança administrativa contestada|alto / média|auditoria com motivo, ator e request id|retenção externa, negações e alertas ainda incompletos|
|I · sessão ou backup exposto|crítico / média|cookies HTTP-only, seleção sem tokens, arquivos privados|TLS real, criptografia de disco e segregação externa a comprovar|
|D · consumo excessivo|alto / média|tamanho, limites de consultas, timeout, 429|limites distribuídos e testes de carga pendentes|
|E · autoelevação|crítico / média|negação padrão, MFA, senha e alvo, proteção do último proprietário|revisar grants do ambiente e concorrência sob carga|
|I · credencial de banco comprometida|crítico / baixa|restrições de grants e bootstrap separado|o contexto SQL é definido pela API, uma conexão de runtime comprometida ainda é crítica|

Dados administrativos não devem incluir agendas pessoais. Tratar solicitações de exclusão por verificação humana. Definir com a operação retenção para histórico, cópias e atendimento antes de produção. Esta avaliação não certifica LGPD, ASVS ou WCAG.
