import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('member and admin login pages offer a clear switch between login types', async () => {
  const [memberLogin, adminLogin] = await Promise.all([
    read('src/pages/AuthPage.jsx'),
    read('src/pages/AdminLoginPage.jsx'),
  ])

  for (const source of [memberLogin, adminLogin]) {
    assert.match(source, /aria-label="Login type"/)
    assert.match(source, /Member Login/)
    assert.match(source, /Admin Login/)
    assert.match(source, /to="\/login"/)
    assert.match(source, /to="\/admin\/login"/)
  }
  assert.match(memberLogin, /aria-current="page"/)
  assert.match(adminLogin, /aria-current="page"/)
})

test('admin login checks the database role and sends authorized admins to the admin dashboard', async () => {
  const adminLogin = await read('src/pages/AdminLoginPage.jsx')
  assert.match(adminLogin, /\.from\('profiles'\)[\s\S]*?\.select\('role'\)[\s\S]*?\.eq\('id', data\.user\.id\)/)
  assert.match(adminLogin, /if \(accountProfile\.role !== 'admin'\)[\s\S]*?auth\.signOut\(\)/)
  assert.match(adminLogin, /navigate\('\/admin\/dashboard', \{ replace: true \}\)/)
})
