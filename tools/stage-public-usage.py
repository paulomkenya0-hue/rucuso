import subprocess
subprocess.run(['git', 'add', '--', 'index.html', 'privacy/index.html', 'css/public-usage.css', 'js/public-usage.js', 'supabase/migrations/036_public_usage_counters.sql', 'tests/public-usage.test.js', 'tests/public-usage-postgres.integration.js', 'PUBLIC_USAGE_SETUP.md', 'tools/stage-public-usage.py'],check=True)
