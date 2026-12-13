const assert=require('node:assert/strict');
(async()=>{const {createServer}=await import('vite');const server=await createServer({server:{middlewareMode:true},appType:'custom'});try{
 const React=await import('react'),{renderToString}=await import('react-dom/server'),{QueryClient,QueryClientProvider}=await import('@tanstack/react-query'),{MemoryRouter}=await import('react-router-dom');
 const {CustomerCoupons}=await server.ssrLoadModule('/src/pages/customer/Coupons.tsx');
 function render(coupons,automatic=null){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});client.setQueryData(['coupon-visibility'],{visible:true});client.setQueryData(['manual-coupons','test'],{coupons});client.setQueryData(['customer','shop-coupon','test'],{coupon:automatic});const html=renderToString(React.createElement(QueryClientProvider,{client},React.createElement(MemoryRouter,null,React.createElement(CustomerCoupons,{customerId:'test'}))));client.clear();return html;}
 const coupon={code:'b'.repeat(32),value:250,merchantName:'Demo shop',merchantId:'shop',status:'available',revealed:false,expiresAt:new Date(Date.now()+86400000).toISOString()};
 let html=render([coupon]);assert(!html.includes('No coupons yet'));assert(html.includes('Scratch to reveal your coupon'));assert(!html.includes('Copy code'),'unrevealed coupon must not display usable code/QR');
 html=render([{...coupon,revealed:true}]);assert(!html.includes('No coupons yet'));assert(html.includes('Demo shop'));assert(html.includes(coupon.code));
 html=render([]);assert(html.includes('No coupons yet'));
 html=render([],coupon);assert(!html.includes('No coupons yet'));
 console.log('PASS: rendered manual scratch/revealed cards, hidden code before reveal, shared empty state for both coupon sources');
 }finally{await server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
