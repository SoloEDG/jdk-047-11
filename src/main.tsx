import { createRoot } from 'react-dom/client';
import './app/styles.css';
import { App } from './app/App';
const root = document.getElementById('root');
if (!root) throw new Error('页面挂载点缺失');
createRoot(root).render(<App />);
