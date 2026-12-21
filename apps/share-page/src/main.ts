import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

// Read-only viewer: no router, no store, no cookies, no analytics (ADR-088).
createApp(App).mount('#app')
