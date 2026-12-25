import { useState } from 'react'
import { Check, Copy, Eye, EyeOff, KeyRound, PlugZap, ShieldCheck } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { MCP_ENDPOINT_URL, MCP_TOOLS } from '../lib/config'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const { showToast } = useToast()

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      showToast('Copied to clipboard', 'success')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast('Could not access clipboard. Select and copy manually.', 'error')
    }
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => void handleCopy()}
      icon={copied ? <Check className="h-3.5 w-3.5 text-[#1e7a4c]" /> : <Copy className="h-3.5 w-3.5" />}
    >
      {copied ? 'Copied' : label}
    </Button>
  )
}

export function ConnectAiPage() {
  const { token } = useAuth()
  const [revealToken, setRevealToken] = useState(false)

  const inspectorCommand = `npx @modelcontextprotocol/inspector@2.0.0 --cli ${MCP_ENDPOINT_URL} --transport http --format json --stored-auth-only --header "Authorization: Bearer <YOUR_TWIGGY_TOKEN>" --method tools/list`

  const genericConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          transport: 'streamable-http',
          url: MCP_ENDPOINT_URL,
          headers: {
            Authorization: 'Bearer <YOUR_TWIGGY_TOKEN>',
          },
        },
      },
    },
    null,
    2,
  )

  const maskedToken = token
    ? `${token.slice(0, 12)}••••••••••••••••••••••••${token.slice(-8)}`
    : ''

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#fff1e9] px-2.5 py-0.5 text-[11px] font-semibold text-[#cf4c19]">
          <PlugZap className="h-3.5 w-3.5" />
          Remote Streamable HTTP MCP
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#1f1a17]">
          Connect external AI assistants
        </h1>
        <p className="text-sm text-[#6b6057]">
          Twiggy exposes an authenticated Streamable HTTP MCP server with {MCP_TOOLS.length} typed tools sharing the
          same commerce services, safety guardrails, and live cart as this web app.
        </p>
      </div>

      {/* Endpoint & Auth */}
      <section className="space-y-5 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <div className="space-y-2">
          <h2 className="font-display text-sm font-bold text-[#1f1a17]">Remote MCP endpoint</h2>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#dfd6c8] bg-[#faf7f2] p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-[#1f1a17] sm:text-sm">
              {MCP_ENDPOINT_URL}
            </code>
            <CopyButton value={MCP_ENDPOINT_URL} label="Copy URL" />
          </div>
          <p className="text-xs text-[#6b6057]">
            Transport: stateless JSON <strong>Streamable HTTP</strong> (exact path <code>/mcp</code>).
            Every request requires a verified <code>Authorization: Bearer &lt;token&gt;</code> header —
            unauthenticated initialize, list, and tool calls are rejected with HTTP 401.
          </p>
        </div>

        <hr className="border-[#efe9df]" />

        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#e85d26]" />
            <h2 className="font-display text-sm font-bold text-[#1f1a17]">Your session bearer token</h2>
            <Badge tone="info">24h JWT</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#dfd6c8] bg-[#faf7f2] p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-[#1f1a17]">
              {token ? (revealToken ? token : maskedToken) : 'Sign in to view your token'}
            </code>
            {token && (
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setRevealToken((v) => !v)}
                  icon={revealToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                >
                  {revealToken ? 'Hide' : 'Reveal'}
                </Button>
                <CopyButton value={token} label="Copy token" />
              </div>
            )}
          </div>
          <p className="text-[11px] text-[#867b72]">
            Keep your access token private. Anyone with this token can access your Twiggy account until it expires.
          </p>
        </div>
      </section>

      {/* Setup snippets */}
      <section className="space-y-4 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#1f1a17]">Setup instructions</h2>
            <p className="mt-0.5 text-xs text-[#6b6057]">
              <strong>Verified local client:</strong> MCP Inspector 2.0.0 CLI (Streamable HTTP +
              manual Bearer header). Compatibility with other clients depends on their support for
              stateless Streamable HTTP with custom bearer headers; OAuth discovery is not enabled.
            </p>
          </div>
          <Badge tone="success">
            <ShieldCheck className="h-3 w-3" />
            Inspector 2.0.0 verified
          </Badge>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
              MCP Inspector 2.0.0 CLI (verified)
            </h3>
            <CopyButton value={inspectorCommand} label="Copy command" />
          </div>
          <pre className="soft-scroll overflow-x-auto rounded-xl border border-[#2f2824] bg-[#1f1a17] p-4 font-mono text-xs leading-relaxed text-[#f7f2ea]">
            {inspectorCommand}
          </pre>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold tracking-wide text-[#5a5048] uppercase">
              Generic Streamable HTTP header configuration
            </h3>
            <CopyButton value={genericConfig} label="Copy JSON" />
          </div>
          <pre className="soft-scroll overflow-x-auto rounded-xl border border-[#2f2824] bg-[#1f1a17] p-4 font-mono text-xs leading-relaxed text-[#f7f2ea]">
            {genericConfig}
          </pre>
        </div>

        <div className="rounded-xl border border-[#f1d59c] bg-[#fef4df] px-3.5 py-2.5 text-xs leading-relaxed text-[#7a4706]">
          <strong>Important safety note:</strong> External MCP clients cannot independently prove
          that a human approved a checkout. Twiggy enforces a five-minute capability token and a
          separate stage-2 rotation for orders above ₹2,000, and forbids relaxing saved profile
          safety constraints or passing account passwords over MCP.
        </div>
      </section>

      {/* 16 MCP Tools — unified grid */}
      <section className="space-y-4 rounded-2xl border border-[#e8e0d3] bg-white p-5 shadow-xs sm:p-6">
        <div>
          <h2 className="font-display text-base font-bold text-[#1f1a17]">
            Available MCP tools ({MCP_TOOLS.length})
          </h2>
          <p className="mt-0.5 text-xs text-[#6b6057]">
            Identity is always derived from the verified Bearer JWT — tools never accept a{' '}
            <code>user_id</code> parameter.
          </p>
        </div>

        <ul className="grid gap-2.5 sm:grid-cols-2">
          {MCP_TOOLS.map((tool) => (
            <li
              key={tool.name}
              className="rounded-xl border border-[#efe9df] bg-[#faf7f2]/70 p-3.5 transition-colors hover:border-[#dfd6c8] hover:bg-[#faf7f2]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono text-xs font-bold text-[#1f1a17]">{tool.name}</code>
                <Badge
                  tone={
                    tool.category === 'read'
                      ? 'success'
                      : tool.category === 'mutation'
                        ? 'info'
                        : 'warm'
                  }
                >
                  {tool.category}
                </Badge>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#6b6057]">{tool.description}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
