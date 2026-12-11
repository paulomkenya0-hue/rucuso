import subprocess
subprocess.run(['git', 'add', '--', 'index.html', 'css/visitor-display.css', 'js/visitor-display.js', 'tests/visitor-display.test.js', 'VISITOR_DISPLAY_SETUP.md', 'tools/stage-visitor-display.py'],check=True)
