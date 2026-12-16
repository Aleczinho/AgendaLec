import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useAuth } from '@/app/providers/AuthProvider'
import { authClient } from '@/lib/auth-client'
import { authErrorMessage, passwordStrength } from '@/lib/authFeedback'

interface LoginPageProps {
  initialMode?: 'login' | 'register'
}

export const LoginPage = ({ initialMode = 'login' }: LoginPageProps) => {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState('')
  const { login, signUp } = useAuth()
  const token = new URLSearchParams(window.location.search).get('token')
  const navigate = useNavigate()
  const strength = mode === 'register' && !token ? passwordStrength(password, email) : null

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    setIsLoading(true)

    try {
      if (token) {
        const result = await authClient.resetPassword({ token, newPassword: password })
        if (result.error) {
          setErrorMessage('Não foi possível alterar a senha. Solicite um novo link e tente novamente.')
          return
        }
        setPassword('')
        navigate('/login', { replace: true })
        setNotice('Senha atualizada. Entre com a nova senha.')
      } else if (mode === 'reset') {
        const result = await authClient.requestPasswordReset({ email, redirectTo: window.location.origin + '/login' })
        if (result.error) throw new Error('Falha na solicitação')
        setNotice('Se o endereço estiver cadastrado, você receberá instruções para redefinir a senha.')
      } else if (mode === 'register') {
        const authenticated = await signUp(email, password)
        if (authenticated) {
          navigate('/calendar', { replace: true })
        } else {
          setNotice('Cadastro realizado. Verifique seu e-mail para confirmar a conta.')
        }
      } else {
        await login(email, password)
        navigate('/calendar', { replace: true })
      }
    } catch (error) {
      setErrorMessage(authErrorMessage(error, mode === 'login' && !token))
    } finally {
      setIsLoading(false)
    }
  }

  const title = token ? 'Escolha sua nova senha' : mode === 'register' ? 'Criar conta' : mode === 'reset' ? 'Redefinir senha' : 'Entrar'

  return (
    <section className="auth-page">
      <div className="auth-card">
        <div className="auth-card-heading">
          <p className="eyebrow">{mode === 'register' ? 'Comece agora' : mode === 'reset' ? 'Recuperação segura' : 'Bem-vindo de volta'}</p>
          <h1>{title}</h1>
          <p>{token ? 'Use pelo menos oito caracteres.' : mode === 'register' ? 'Crie sua conta para organizar sua rotina.' : mode === 'reset' ? 'Informe seu e-mail para receber as instruções.' : 'Entre para continuar sua organização.'}</p>
        </div>

        <form onSubmit={handleSubmit} onChange={() => setErrorMessage('')} className="auth-form">
          {!token && <div className="auth-field">
            <label htmlFor="email">E-mail</label>
            <Input
              id="email"
              type="email"
              placeholder="seu@email.com"
              value={email}
              onChange={event => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>}

          {mode !== 'reset' && (
            <div className="auth-field">
              <label htmlFor="password">Senha</label>
              <Input
                id="password"
                type="password"
                placeholder="Sua senha"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete={token || mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'login' && !token ? 1 : 8}
                aria-describedby={strength ? 'password-strength' : undefined}
                required
              />
              {strength && (
                <div id="password-strength" className="password-strength" role="status" aria-atomic="true">
                  {strength.level > 0 && (
                    <div className="strength-row" data-level={strength.level}>
                      <span className="strength-track" aria-hidden="true">
                        {[1, 2, 3].map(step => <span key={step} className={step <= strength.level ? 'filled' : ''} />)}
                      </span>
                      <strong>{strength.label}</strong>
                    </div>
                  )}
                  {strength.hint}
                </div>
              )}
            </div>
          )}

          {errorMessage && <p role="alert" className="auth-message auth-error">{errorMessage}</p>}
          {notice && <p role="status" className="auth-message auth-success">{notice}</p>}

          <Button type="submit" disabled={isLoading} className="auth-submit">
            {isLoading ? 'Aguarde...' : token ? 'Salvar nova senha' : mode === 'register' ? 'Criar conta' : mode === 'reset' ? 'Enviar instruções' : 'Entrar'}
          </Button>
        </form>

        <div className="auth-links">
          {!token && mode === 'login' && (
            <>
              <button type="button" className="text-primary" disabled={isLoading} onClick={() => {
                setErrorMessage('')
                setNotice('')
                setMode('reset')
              }}>
                Esqueci minha senha
              </button>
              <p>Não tem uma conta? <Link className="text-primary" to="/register">Cadastre-se</Link></p>
            </>
          )}
          {mode === 'register' && (
            <p>Já tem uma conta? <Link className="text-primary" to="/login">Entrar</Link></p>
          )}
          {mode === 'reset' && (
            <button type="button" className="text-primary" disabled={isLoading} onClick={() => {
              setErrorMessage('')
              setNotice('')
              setMode('login')
            }}>
              Voltar para entrar
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
