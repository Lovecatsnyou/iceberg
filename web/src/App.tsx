import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Guest from './pages/Guest'
import Admin from './pages/Admin'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/g/:tableId" element={<Guest />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/g/12" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
