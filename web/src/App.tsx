import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Guest from './pages/Guest'
import Admin from './pages/Admin'
import { useParams } from 'react-router-dom'
function Table() {
  const { tableId } = useParams()
  return <Guest key={tableId} />
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/g/:tableId" element={<Table />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/waiter" element={<Admin waiter />} />
        <Route path="*" element={<Navigate to="/g/12" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
