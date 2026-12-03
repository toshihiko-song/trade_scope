"""Built-in indicators, written in pinelite so users can open and modify them."""

PRESETS: dict[str, str] = {
    "Moving Average Ribbon": '''//@version=5
indicator("MA Ribbon", overlay=true)
src = input.source(close, "Source")
fast = input.int(9, "Fast EMA", minval=1)
mid = input.int(21, "Mid EMA", minval=1)
slow = input.int(50, "Slow EMA", minval=1)
trend = input.int(200, "Trend SMA", minval=1)
plot(ta.ema(src, fast), "EMA Fast", color=#5eead4, linewidth=1)
plot(ta.ema(src, mid), "EMA Mid", color=#818cf8, linewidth=1)
plot(ta.ema(src, slow), "EMA Slow", color=#c084fc, linewidth=2)
plot(ta.sma(src, trend), "SMA Trend", color=#fbbf24, linewidth=2)
''',
    "Bollinger Bands": '''//@version=5
indicator("Bollinger Bands", shorttitle="BB", overlay=true)
length = input.int(20, "Length", minval=1)
mult = input.float(2.0, "StdDev", minval=0.1, step=0.1)
src = input.source(close, "Source")
[basis, upper, lower] = ta.bb(src, length, mult)
plot(basis, "Basis", color=#f59e0b)
u = plot(upper, "Upper", color=#818cf8)
l = plot(lower, "Lower", color=#818cf8)
fill(u, l, color=color.new(#818cf8, 92))
''',
    "Supertrend": '''//@version=5
indicator("Supertrend", overlay=true)
atrPeriod = input.int(10, "ATR Length", minval=1)
factor = input.float(3.0, "Factor", minval=0.1, step=0.1)
[st, direction] = ta.supertrend(factor, atrPeriod)
plot(direction < 0 ? st : na, "Up Trend", color=#2dd4bf, linewidth=2, style=plot.style_linebr)
plot(direction > 0 ? st : na, "Down Trend", color=#fb7185, linewidth=2, style=plot.style_linebr)
plotshape(direction < 0 and direction[1] > 0, "Buy", shape.triangleup, location.belowbar, #2dd4bf, size=size.small)
plotshape(direction > 0 and direction[1] < 0, "Sell", shape.triangledown, location.abovebar, #fb7185, size=size.small)
alertcondition(direction < 0 and direction[1] > 0, "Supertrend Buy", "Supertrend flipped up on {{ticker}}")
alertcondition(direction > 0 and direction[1] < 0, "Supertrend Sell", "Supertrend flipped down on {{ticker}}")
''',
    "VWAP": '''//@version=5
indicator("VWAP", overlay=true)
src = input.source(hlc3, "Source")
plot(ta.vwap(src), "VWAP", color=#e879f9, linewidth=2)
''',
    "RSI": '''//@version=5
indicator("Relative Strength Index", shorttitle="RSI")
length = input.int(14, "Length", minval=1)
src = input.source(close, "Source")
r = ta.rsi(src, length)
plot(r, "RSI", color=#a78bfa, linewidth=2)
top = hline(70, "Overbought", color=#fb7185)
hline(50, "Middle", color=#64748b, linestyle=hline.style_dotted)
bottom = hline(30, "Oversold", color=#2dd4bf)
fill(top, bottom, color=color.new(#a78bfa, 92))
alertcondition(ta.crossover(r, 70), "RSI Overbought", "RSI crossed above 70")
alertcondition(ta.crossunder(r, 30), "RSI Oversold", "RSI crossed below 30")
''',
    "MACD": '''//@version=5
indicator("MACD")
fast = input.int(12, "Fast", minval=1)
slow = input.int(26, "Slow", minval=1)
signal = input.int(9, "Signal", minval=1)
[macdLine, signalLine, hist] = ta.macd(close, fast, slow, signal)
plot(hist, "Histogram", style=plot.style_columns, color=hist >= 0 ? (hist > hist[1] ? #2dd4bf : color.new(#2dd4bf, 50)) : (hist < hist[1] ? #fb7185 : color.new(#fb7185, 50)))
plot(macdLine, "MACD", color=#60a5fa, linewidth=2)
plot(signalLine, "Signal", color=#f59e0b, linewidth=2)
alertcondition(ta.crossover(macdLine, signalLine), "MACD Bullish Cross", "MACD crossed above signal")
alertcondition(ta.crossunder(macdLine, signalLine), "MACD Bearish Cross", "MACD crossed below signal")
''',
    "Stochastic": '''//@version=5
indicator("Stochastic", shorttitle="Stoch")
periodK = input.int(14, "%K Length", minval=1)
smoothK = input.int(1, "%K Smoothing", minval=1)
periodD = input.int(3, "%D Smoothing", minval=1)
k = ta.sma(ta.stoch(close, high, low, periodK), smoothK)
d = ta.sma(k, periodD)
plot(k, "%K", color=#60a5fa)
plot(d, "%D", color=#f59e0b)
h0 = hline(80, "Upper", color=#64748b)
h1 = hline(20, "Lower", color=#64748b)
fill(h0, h1, color=color.new(#60a5fa, 94))
''',
    "ATR": '''//@version=5
indicator("Average True Range", shorttitle="ATR")
length = input.int(14, "Length", minval=1)
plot(ta.atr(length), "ATR", color=#f472b6, linewidth=2)
''',
}
