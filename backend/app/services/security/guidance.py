"""Built-in impact and remediation guidance, keyed by CWE.

Based on the OWASP Cheat Sheet Series and MITRE CWE descriptions. Used for
every finding, so each one has dependable advice even when no LLM is
configured. AI explanations add project-specific detail on top.
"""

from app.services.security.common import cwe_ids

OWASP_CHEATSHEETS = "https://cheatsheetseries.owasp.org/cheatsheets"

GUIDANCE: dict[str, dict] = {
    "CWE-89": {
        "impact": "An attacker can read, change or delete any data in the database, and sometimes run commands on the database server.",
        "fix": [
            "Use parameterized queries / prepared statements (e.g. cursor.execute(\"... WHERE id = %s\", (uid,))) or the ORM's query builder.",
            "Never build SQL with f-strings, + or .format() from request data.",
            "Validate input types (e.g. cast IDs to int) as an extra layer.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/SQL_Injection_Prevention_Cheat_Sheet.html",
    },
    "CWE-78": {
        "impact": "An attacker can run arbitrary operating-system commands with the application's privileges, often leading to full server takeover.",
        "fix": [
            "Avoid shell=True / exec(string); pass arguments as a list (subprocess.run([\"ping\", \"-c\", \"1\", host])).",
            "Validate input against a strict allow-list (e.g. a hostname regex) before use.",
            "Prefer a library API over calling external commands at all.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/OS_Command_Injection_Defense_Cheat_Sheet.html",
    },
    "CWE-79": {
        "impact": "Attackers can inject scripts that run in other users' browsers, stealing sessions, credentials or performing actions as them.",
        "fix": [
            "Render user data through a templating engine with auto-escaping instead of concatenating HTML.",
            "Escape output for the right context (HTML, attribute, JS, URL).",
            "Add a Content-Security-Policy header as defence in depth.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Cross_Site_Scripting_Prevention_Cheat_Sheet.html",
    },
    "CWE-94": {
        "impact": "User-controlled input is executed as code, giving an attacker full control of the application process.",
        "fix": [
            "Remove eval/exec/new Function on any data that can come from users.",
            "Use a safe parser instead (json.loads, ast.literal_eval, a math-expression library).",
        ],
        "reference": "https://cwe.mitre.org/data/definitions/94.html",
    },
    "CWE-95": {
        "impact": "User-controlled input is evaluated as code, giving an attacker full control of the application process.",
        "fix": [
            "Remove eval() on untrusted input; use a dedicated parser (json.parse, a math expression library).",
        ],
        "reference": "https://cwe.mitre.org/data/definitions/95.html",
    },
    "CWE-502": {
        "impact": "Deserializing untrusted data (pickle, yaml.load, Java serialization) lets an attacker run arbitrary code on the server.",
        "fix": [
            "Never unpickle/deserialize data from users; use JSON or another data-only format.",
            "For YAML use yaml.safe_load; for signed data verify an HMAC before deserializing.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Deserialization_Cheat_Sheet.html",
    },
    "CWE-798": {
        "impact": "Anyone with access to the code or its history can use this credential. Leaked keys are routinely harvested from public repositories within minutes.",
        "fix": [
            "Revoke / rotate the credential now: removing it from the code does not make it safe again.",
            "Load secrets from environment variables or a secrets manager (e.g. os.environ[\"API_KEY\"]).",
            "Remove it from git history (git filter-repo or BFG) if the repository was ever shared.",
            "Add a pre-commit secret scanner (detect-secrets, gitleaks) to stop it happening again.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Secrets_Management_Cheat_Sheet.html",
    },
    "CWE-295": {
        "impact": "TLS certificate checks are disabled, so attackers on the network can intercept and modify traffic (man-in-the-middle).",
        "fix": [
            "Remove verify=False / rejectUnauthorized: false.",
            "If you use an internal CA, point the client at its CA bundle instead of disabling verification.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Transport_Layer_Security_Cheat_Sheet.html",
    },
    "CWE-327": {
        "impact": "Broken or weak cryptography can be reversed or forged, exposing protected data.",
        "fix": [
            "Use modern algorithms: AES-GCM for encryption, SHA-256+ for integrity.",
            "Hash passwords with a slow password hash (argon2, bcrypt, scrypt), never MD5/SHA1.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Cryptographic_Storage_Cheat_Sheet.html",
    },
    "CWE-328": {
        "impact": "Weak hashes (MD5, SHA1) can be cracked or collided, e.g. recovering passwords from leaked hashes.",
        "fix": [
            "For passwords use argon2/bcrypt/scrypt; for integrity use SHA-256 or better.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Password_Storage_Cheat_Sheet.html",
    },
    "CWE-916": {
        "impact": "Passwords hashed with a fast hash can be brute-forced quickly after a database leak.",
        "fix": ["Use argon2id, bcrypt or scrypt with a per-user salt."],
        "reference": f"{OWASP_CHEATSHEETS}/Password_Storage_Cheat_Sheet.html",
    },
    "CWE-22": {
        "impact": "Attackers can read or overwrite files outside the intended folder (e.g. ../../etc/passwd, application secrets).",
        "fix": [
            "Resolve the final path and check it stays inside the allowed base directory.",
            "Use only the file name (os.path.basename) or map IDs to files on the server side.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/File_Upload_Cheat_Sheet.html",
    },
    "CWE-918": {
        "impact": "The server can be made to send requests to internal systems (cloud metadata, admin panels), leaking data or credentials.",
        "fix": [
            "Allow-list the hosts the server may call; block private and link-local IP ranges.",
            "Do not pass user-supplied URLs straight to HTTP clients.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html",
    },
    "CWE-611": {
        "impact": "XML external entities let attackers read server files or make network requests.",
        "fix": ["Disable DTDs/external entities, or use defusedxml in Python."],
        "reference": f"{OWASP_CHEATSHEETS}/XML_External_Entity_Prevention_Cheat_Sheet.html",
    },
    "CWE-352": {
        "impact": "Other websites can make a logged-in user's browser perform actions on this application.",
        "fix": ["Enable CSRF protection middleware (csurf, Django CSRF, Flask-WTF) or use SameSite cookies with tokens."],
        "reference": f"{OWASP_CHEATSHEETS}/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html",
    },
    "CWE-489": {
        "impact": "Debug mode exposes stack traces, internals and sometimes an interactive console that allows code execution.",
        "fix": ["Disable debug mode in production; control it with an environment variable that defaults to off."],
        "reference": "https://cwe.mitre.org/data/definitions/489.html",
    },
    "CWE-215": {
        "impact": "Debug information exposes internal details that help attackers.",
        "fix": ["Turn off debug output in production builds."],
        "reference": "https://cwe.mitre.org/data/definitions/215.html",
    },
    "CWE-668": {
        "impact": "A resource is exposed more widely than intended (e.g. a service listening on all interfaces).",
        "fix": ["Bind to localhost or a specific interface unless public access is required, and put it behind a firewall."],
        "reference": "https://cwe.mitre.org/data/definitions/668.html",
    },
    "CWE-250": {
        "impact": "The container runs as root, so any compromise of the app gives root inside the container and eases container escape.",
        "fix": ["Create an unprivileged user in the Dockerfile and switch to it with USER before CMD/ENTRYPOINT."],
        "reference": f"{OWASP_CHEATSHEETS}/Docker_Security_Cheat_Sheet.html",
    },
    "CWE-269": {
        "impact": "Excessive privileges increase the damage an attacker can do after a compromise.",
        "fix": ["Run with the least privileges needed."],
        "reference": "https://cwe.mitre.org/data/definitions/269.html",
    },
    "CWE-601": {
        "impact": "Attackers can craft links on your domain that redirect victims to phishing sites.",
        "fix": ["Only redirect to relative paths or an allow-list of known URLs."],
        "reference": f"{OWASP_CHEATSHEETS}/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html",
    },
    "CWE-330": {
        "impact": "Predictable random values (tokens, IDs, passwords) can be guessed by attackers.",
        "fix": ["Use a cryptographically secure generator (secrets module, crypto.randomBytes, SecureRandom)."],
        "reference": "https://cwe.mitre.org/data/definitions/330.html",
    },
    "CWE-338": {
        "impact": "A non-cryptographic random generator makes security tokens guessable.",
        "fix": ["Use secrets.token_urlsafe() / crypto.randomBytes() for anything security-related."],
        "reference": "https://cwe.mitre.org/data/definitions/338.html",
    },
    "CWE-347": {
        "impact": "Tokens can be forged or tampered with when signatures are not verified properly.",
        "fix": ["Always verify JWT signatures, pin the allowed algorithms and reject 'none'."],
        "reference": f"{OWASP_CHEATSHEETS}/JSON_Web_Token_for_Java_Cheat_Sheet.html",
    },
    "CWE-522": {
        "impact": "Credentials are stored or sent in a way that lets attackers recover them.",
        "fix": ["Use a strong secret loaded from configuration, and protect credentials in transit and at rest."],
        "reference": "https://cwe.mitre.org/data/definitions/522.html",
    },
    "CWE-319": {
        "impact": "Data sent in cleartext (HTTP, plain sockets) can be read and modified on the network.",
        "fix": ["Use HTTPS/TLS for all traffic carrying sensitive data."],
        "reference": f"{OWASP_CHEATSHEETS}/Transport_Layer_Security_Cheat_Sheet.html",
    },
    "CWE-942": {
        "impact": "A permissive CORS policy lets any website read responses from your API using visitors' credentials.",
        "fix": ["Allow only your known front-end origins; never combine '*' with credentials."],
        "reference": f"{OWASP_CHEATSHEETS}/HTML5_Security_Cheat_Sheet.html#cross-origin-resource-sharing",
    },
    "CWE-1333": {
        "impact": "A regular expression with catastrophic backtracking lets one request freeze the server (ReDoS).",
        "fix": ["Rewrite the regex to avoid nested quantifiers, or bound the input length."],
        "reference": "https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS",
    },
    "CWE-200": {
        "impact": "Sensitive information is exposed to people who should not see it.",
        "fix": ["Return generic error messages and avoid leaking internals or personal data."],
        "reference": "https://cwe.mitre.org/data/definitions/200.html",
    },
    "CWE-532": {
        "impact": "Secrets or personal data written to logs can be read by anyone with log access.",
        "fix": ["Remove sensitive values from log statements or redact them."],
        "reference": f"{OWASP_CHEATSHEETS}/Logging_Cheat_Sheet.html",
    },
    "CWE-77": {
        "impact": "Injected input changes the command that is executed (e.g. in CI scripts), letting attackers run their own commands.",
        "fix": [
            "In GitHub Actions, pass untrusted values (PR titles, branch names) through env: variables and quote them, never inline ${{ }} in run:.",
        ],
        "reference": "https://securitylab.github.com/resources/github-actions-untrusted-input/",
    },
    "CWE-913": {
        "impact": "Untrusted input reaches a dynamic code-management feature, enabling code execution or object tampering.",
        "fix": ["Do not let user input choose classes, attributes or code to run; use an allow-list."],
        "reference": "https://cwe.mitre.org/data/definitions/913.html",
    },
    "CWE-1395": {
        "impact": "A dependency with known vulnerabilities can be exploited through your application, using publicly documented attacks.",
        "fix": ["Upgrade to a fixed version, re-run your tests, and keep dependencies updated (Dependabot/Renovate)."],
        "reference": "https://owasp.org/Top10/A06_2021-Vulnerable_and_Outdated_Components/",
    },
}

CATEGORY_DEFAULTS = {
    "secret": GUIDANCE["CWE-798"],
    "dependency": GUIDANCE["CWE-1395"],
    "supply_chain": {
        "impact": "Installing this package could pull attacker-controlled code into your project and CI.",
        "fix": [
            "Check the package name is correct and is the official package you intended.",
            "Remove it if it is not needed; pin exact versions with a lockfile.",
        ],
        "reference": "https://owasp.org/www-project-top-10-ci-cd-security-risks/CICD-SEC-03-Dependency-Chain-Abuse",
    },
    "sensitive_file": {
        "impact": "The file may contain credentials or private data that anyone with repository access can read.",
        "fix": [
            "Remove the file from the repository and add it to .gitignore.",
            "Rotate any credentials it contained; also purge it from git history if the repo was shared.",
        ],
        "reference": f"{OWASP_CHEATSHEETS}/Secrets_Management_Cheat_Sheet.html",
    },
    "config": {
        "impact": "This configuration weakens the security of the deployment.",
        "fix": ["Apply the secure setting described in the finding."],
        "reference": "https://owasp.org/Top10/A05_2021-Security_Misconfiguration/",
    },
    "code": {
        "impact": "This code pattern can be abused by an attacker if untrusted data reaches it.",
        "fix": ["Follow the rule's recommendation and validate untrusted input."],
        "reference": "https://owasp.org/Top10/",
    },
}


def guidance_for(category: str, cwes: list[str]) -> dict:
    for cwe in cwe_ids(cwes):
        if cwe in GUIDANCE:
            return {**GUIDANCE[cwe], "cwe": cwe}
    return dict(CATEGORY_DEFAULTS.get(category, CATEGORY_DEFAULTS["code"]))
