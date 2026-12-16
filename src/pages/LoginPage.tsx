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
  const [challenge,setChallenge] = useState<'totp'|'backup'|null>(null)
  const [code,setCode] = useState('')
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
      if (challenge) {
        const result = challenge==='totp'
          ? await authClient.twoFactor.verifyTotp({code:code.trim()})
          : await authClient.twoFactor.verifyBackupCode({code:code.trim()})
        if(result.error) {setErrorMessage('Código inválido ou expirado. Confira ou entre novamente.');return}
        window.location.replace('/calendar')
        return
      }
      if ((token || mode==='register') && (new TextEncoder().encode(password).length>72 || [...password].length<12)) {
        setErrorMessage('Use pelo menos 12 caracteres e até 72 bytes.')
        return
      }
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
        if (!await login(email, password)) {
          setPassword('')
          setChallenge('totp')
          return
        }
        navigate('/calendar', { replace: true })
      }
    } catch (error) {
      setErrorMessage(authErrorMessage(error, mode === 'login' && !token))
    } finally {
      setIsLoading(false)
    }
  }

  const title = challenge ? 'Verifique seu acesso' : token ? 'Escolha sua nova senha' : mode === 'register' ? 'Criar conta' : mode === 'reset' ? 'Redefinir senha' : 'Entrar'

  return (
    <section className="auth-page">
      <div className="auth-card">
        <div className="auth-card-heading">
          <p className="eyebrow">{mode === 'register' ? 'Comece agora' : mode === 'reset' ? 'Recuperação segura' : 'Bem-vindo de volta'}</p>
          <h1>{title}</h1>
          <p>{challenge ? 'Informe o código do autenticador ou use um código de recuperação.' : token ? 'Use pelo menos 12 caracteres e até 72 bytes.' : mode === 'register' ? 'Crie sua conta para organizar sua rotina.' : mode === 'reset' ? 'Informe seu e-mail para receber as instruções.' : 'Entre para continuar sua organização.'}</p>
        </div>

        <form onSubmit={handleSubmit} onChange={() => setErrorMessage('')} className="auth-form">
          {challenge && <div className="auth-field">
            <label htmlFor="otp">{challenge==='totp'?'Código do autenticador':'Código de recuperação'}</label>
            <Input id="otp" autoComplete="one-time-code" inputMode={challenge==='totp'?'numeric':'text'} required value={code} onChange={e=>setCode(e.target.value)}/>
            <button type="button" className="text-primary" onClick={()=>{setChallenge(challenge==='totp'?'backup':'totp'); setCode('');setErrorMessage('')}}>{challenge==='totp'?'Usar código de recuperação':'Usar autenticador'}</button>
            <button type="button" className="text-primary" onClick={()=>{setChallenge(null);setCode('');setErrorMessage('')}}>Voltar ao login</button>
          </div>}
          {!challenge && !token && <div className="auth-field">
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

          {!challenge && mode !== 'reset' && (
            <div className="auth-field">
              <label htmlFor="password">Senha</label>
              <Input
                id="password"
                type="password"
                placeholder="Sua senha"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete={token || mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'login' && !token ? 1 : 12}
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
          {!challenge && !token && mode === 'login' && (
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
