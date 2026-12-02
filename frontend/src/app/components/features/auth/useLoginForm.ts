import { useState } from 'react';
import { useApp } from '../../../context/AppContext';

export function useLoginForm() {
  const { login, navigate, loginNotice, setLoginNotice } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const ok = await login(email, password);
      if (ok) {
        const query = new URLSearchParams(window.location.search);
        if (query.get('volver') === 'checkout') {
          query.delete('volver');
          window.location.assign('/checkout' + (query.size ? '?' + query : ''));
          return;
        }
        navigate('landing');
      } else {
        setError('Credenciales incorrectas. Verifica tu correo y contraseña.');
      }
    } catch {
      setError('Ocurrió un error inesperado al intentar iniciar sesión.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleShowPw = () => setShowPw(!showPw);

  const handleEmailChange = (val: string) => {
    setEmail(val);
    if (error) setError('');
    if (loginNotice) setLoginNotice(null);
  };

  const handlePasswordChange = (val: string) => {
    setPassword(val);
    if (error) setError('');
    if (loginNotice) setLoginNotice(null);
  };

  return {
    email,
    password,
    showPw,
    error,
    isLoading,
    handleSubmit,
    toggleShowPw,
    handleEmailChange,
    handlePasswordChange,
  };
}
