'use client';

import { useState, useEffect } from 'react';
import type { UserSession } from './Dashboard'; // Assuming UserSession is exported from Dashboard
import QRCode from 'qrcode';
import { generateAuthUrl, loginWithAuthUrl } from '../services/pubky.js';
import dynamic from 'next/dynamic';

const Dashboard = dynamic(() => import('./Dashboard'), {
  loading: () => <div className="min-h-screen bg-gray-900 flex items-center justify-center"><p className="text-white text-xl">Loading dashboard...</p></div>,
  ssr: false
});

export interface QRAuthProps {
  session: UserSession | null;
  handleLogin: (session: UserSession) => void;
  handleLogout: () => void;
}

export default function QRAuth({ session, handleLogin, handleLogout }: QRAuthProps) {
  const [authUrl, setAuthUrl] = useState('');
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Generating auth URL...');

  useEffect(() => {
    let abortController = new AbortController();

    const handleGenerateAuthUrl = async () => {
      try {
        const result = await generateAuthUrl();
        if (!result) {
          throw new Error('Failed to generate auth URL');
        }
        
        const { url, promise } = result;
        setAuthUrl(url);
        setStatus('Auth URL generated. Waiting for connection...');

        console.log('Waiting for auth request response...');
        const response = await promise;
        console.log('Auth response received:', response);
        
        // Extract pubkey from the response (it's a PublicKey object)
        const extractedPubkey = response.z32();
        console.log('Extracted pubkey:', extractedPubkey);
        
        const loginResult = await loginWithAuthUrl(extractedPubkey);
        
                if (loginResult.success && loginResult.session) {
          // Construct a full UserSession object to satisfy the interface
          const newSession: UserSession = {
            ...loginResult.session,
            userProfile: null, // Will be fetched by the dashboard
            pickyAppExists: undefined, // Will be checked by the dashboard
            lastSync: Date.now()
          };
          handleLogin(newSession);
        } else {
          throw new Error(loginResult.error || 'Login failed');
        }
        setStatus('✅ Successfully connected! Redirecting to dashboard...');
        
        // Clear QR code after successful login
        setQrCodeDataUrl('');
        setAuthUrl('');
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Auth error:', err);
          setError(`Authentication error: ${err.message}`);
          setStatus('Authentication failed.');
        }
      }
    };

    handleGenerateAuthUrl();

    return () => {
      abortController.abort();
    };
  }, [handleLogin]);

  useEffect(() => {
    if (authUrl) {
      QRCode.toDataURL(authUrl, {
        width: 400, // Generate a larger QR code for better quality when scaled
        margin: 2,
        color: {
          dark: '#000000',
          light: '#ffffff'
        },
        errorCorrectionLevel: 'M'
      })
      .then((dataURL: string) => {
        setQrCodeDataUrl(dataURL);
        console.log('✅ QR code DataURL generated successfully.');
      })
      .catch((err: any) => {
        console.error('❌ QR generation error:', err);
        setError('QR code generation error: ' + err.message);
      });
    }
  }, [authUrl]);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(authUrl).then(() => {
      alert('URL copied to clipboard!');
    }, (err) => {
      console.error('Could not copy text: ', err);
      alert('Error while copying the URL.');
    });
  };

  // If user is authenticated, show Dashboard
  if (session) {
    return <Dashboard session={session} onLogout={handleLogout} />;
  }

  // Otherwise, show authentication interface
  return (
    <div className="min-h-screen bg-gray-900 flex items-center justify-center px-4">
      <div className="flex flex-col items-center gap-6 p-8 border border-gray-700 rounded-lg bg-gray-800 shadow-xl w-full max-w-2xl">
        <div className="text-center mb-4">
          <h1 className="text-3xl font-bold text-white mb-2">Picky</h1>
          <p className="text-gray-400">Pubky Ring authentication</p>
        </div>
        
        {error && <div className="text-red-400 font-bold bg-red-900/20 border border-red-700 rounded p-3 w-full text-center">{error}</div>}
        <div className="text-gray-300 italic text-center">{status}</div>
        
        {qrCodeDataUrl ? (
          <div className="bg-white p-4 rounded-lg w-full max-w-xs sm:max-w-sm">
            <div
              className="relative cursor-pointer hover:opacity-80 transition-opacity flex justify-center"
              onClick={copyToClipboard}
              title="Click to copy the URL"
            >
              <img src={qrCodeDataUrl} alt="QR Code" className="w-full h-auto rounded-md" />
            </div>
          </div>
        ) : (
          <div className="w-full max-w-xs sm:max-w-sm h-auto aspect-square flex items-center justify-center bg-gray-700 border-2 border-dashed border-gray-600 rounded-lg">
            <span className="text-gray-400 text-lg">Generating QR code...</span>
          </div>
        )}
        
        <div className="text-center text-sm text-gray-400 mt-4">
          <p>Scan the QR code with</p>
          <p className="font-semibold text-gray-300">Pubky Ring</p>
        </div>
      </div>
    </div>
  );
}
