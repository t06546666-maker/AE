import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {Layout} from '../src/components/Layout';
import {ToastProvider} from '../src/toast';
import '../src/i18n';
import '../src/styles.css';
import '../src/compact-interface.css';
// Local-only fixture; no credentials and no live API requests.
window.fetch=async()=>new Response(JSON.stringify({notifications:[],unreadCount:0}),{headers:{'Content-Type':'application/json'}});
createRoot(document.getElementById('root')!).render(<BrowserRouter><QueryClientProvider client={new QueryClient()}><ToastProvider><Layout user={{id:'fixture-admin',role:'admin',full_name:'Sidebar test',email:'test@example.invalid',merchant_id:null}} onLogout={()=>{document.getElementById('root')!.textContent='Signed out (test only)'}}><h1>Admin sidebar test</h1></Layout></ToastProvider></QueryClientProvider></BrowserRouter>);
